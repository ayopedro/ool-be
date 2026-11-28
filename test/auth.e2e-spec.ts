import { Controller, Get, INestApplication, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import type { RequestWithUser } from '../src/auth/authenticated-request';
import { AuthStrategy } from '../src/common/decorators/auth-strategy.decorator';
import { IsPublic } from '../src/common/decorators/is-public.decorator';
import { Scopes } from '../src/common/decorators/scopes.decorator';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { AuthTokenStore } from '../src/auth/auth-token.store';

const accessSecret = 'test-access-secret';
const refreshSecret = 'test-refresh-secret';

@Controller('auth-test')
@Scopes('controller:scope')
class AuthTestController {
  @Get('public')
  @IsPublic()
  publicRoute() {
    return 'public';
  }

  @Get('identity')
  @Scopes('events:view', 'events:edit')
  identity(@Req() req: RequestWithUser) {
    return { ...req.user, id: req.user.id };
  }

  @Get('controller-scope')
  controllerScope() {
    return 'ok';
  }

  @Get('refresh')
  @AuthStrategy('refresh')
  @Scopes('session:refresh')
  refresh() {
    return 'ok';
  }
}

@Controller('auth-default')
class DefaultAuthTestController {
  @Get()
  protectedRoute() {
    return 'ok';
  }
}

@Controller('auth-public')
@IsPublic()
class PublicAuthTestController {
  @Get('private')
  @IsPublic(false)
  privateRoute() {
    return 'ok';
  }
}

const activeUser = {
  id: 'user-1',
  email: 'user@example.test',
  isActive: true,
  emailVerified: true,
  tokenVersion: 0,
  role: { name: 'member', scopes: [{ name: 'events:edit' }] },
  member: null,
};

function token(
  type: 'access' | 'refresh' = 'access',
  secret = type === 'access' ? accessSecret : refreshSecret,
) {
  return sign(
    {
      sub: 'user-1',
      type,
      ver: 0,
      ...(type === 'refresh' && { sid: 'session-1' }),
    },
    secret,
    { expiresIn: '5m' },
  );
}

describe('authentication and scopes (e2e)', () => {
  let app: INestApplication;
  const findUnique = vi.fn();
  const findSession = vi.fn();
  const findAuditEvents = vi.fn();

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', accessSecret);
    vi.stubEnv('JWT_REFRESH_SECRET', refreshSecret);
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    findUnique.mockReset().mockResolvedValue(activeUser);
    findSession.mockReset().mockResolvedValue({ id: 'session-1' });
    findAuditEvents.mockReset().mockResolvedValue([]);

    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [
        AuthTestController,
        DefaultAuthTestController,
        PublicAuthTestController,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        user: { findUnique },
        refreshSession: { findFirst: findSession },
        auditEvent: { findMany: findAuditEvents },
      })
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .overrideProvider(AuthTokenStore)
      .useValue({ hasSession: findSession })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('allows public routes but requires authentication by default', async () => {
    await request(app.getHttpServer())
      .get('/auth-test/public')
      .set('Authorization', 'Bearer invalid')
      .expect(200);
    await request(app.getHttpServer()).get('/auth-default').expect(401);
    await request(app.getHttpServer()).get('/auth-public/private').expect(401);
    expect(findUnique).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .get('/auth-public/private')
      .set('Authorization', `Bearer ${token()}`)
      .expect(200);
  });

  it('restricts audit records to audit:read and validates pagination', async () => {
    await request(app.getHttpServer()).get('/audit').expect(401);
    await request(app.getHttpServer())
      .get('/audit')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      role: { name: 'auditor', scopes: [{ name: 'audit:read' }] },
    });
    await request(app.getHttpServer())
      .get('/audit?limit=2&offset=1')
      .set('Authorization', `Bearer ${token()}`)
      .expect(200);
    expect(findAuditEvents).toHaveBeenCalledWith({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 2,
      skip: 1,
    });
    for (const query of [
      'limit=0',
      'limit=101',
      'offset=-1',
      'offset=2147483648',
      'limit=no',
    ]) {
      const response = await request(app.getHttpServer())
        .get(`/audit?${query}`)
        .set('Authorization', `Bearer ${token()}`);
      expect(response.status, query).toBe(400);
    }
  });

  it('rejects invalid signatures, missing claims, wrong algorithms and expired tokens', async () => {
    const invalidTokens = [
      'invalid',
      token('access', 'wrong-secret'),
      sign({ sub: 'user-1', type: 'access' }, accessSecret),
      sign({ type: 'access' }, accessSecret, { expiresIn: '5m' }),
      sign({ sub: 'user-1', type: 'refresh' }, accessSecret, {
        expiresIn: '5m',
      }),
      sign({ sub: 'user-1', type: 'access' }, accessSecret, {
        expiresIn: '5m',
        algorithm: 'HS384',
      }),
      sign({ sub: 'user-1', type: 'access' }, accessSecret, {
        expiresIn: -1,
      }),
    ];

    for (const invalid of invalidTokens) {
      await request(app.getHttpServer())
        .get('/auth-default')
        .set('Authorization', `Bearer ${invalid}`)
        .expect(401);
    }
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects deleted or inactive users and surfaces database failures', async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      ...activeUser,
      isActive: false,
    });
    for (let i = 0; i < 2; i++) {
      await request(app.getHttpServer())
        .get('/auth-default')
        .set('Authorization', `Bearer ${token()}`)
        .expect(401);
    }
    findUnique.mockRejectedValueOnce(new Error('database unavailable'));
    await request(app.getHttpServer())
      .get('/auth-default')
      .set('Authorization', `Bearer ${token()}`)
      .expect(500)
      .expect({
        error: { statusCode: 500, message: 'Internal server error' },
      });
  });

  it('checks current role scopes with any-of semantics, without wildcard grants', async () => {
    const response = await request(app.getHttpServer())
      .get('/auth-test/identity')
      .set('Authorization', `Bearer ${token()}`)
      .expect(200);
    expect(response.body.data).toEqual(activeUser);
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        select: expect.not.objectContaining({ passwordHash: true }),
      }),
    );

    await request(app.getHttpServer())
      .get('/auth-test/controller-scope')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      role: { name: 'member', scopes: [{ name: 'all' }] },
    });
    await request(app.getHttpServer())
      .get('/auth-test/identity')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
  });

  it('uses the refresh secret and type only on refresh routes', async () => {
    findUnique.mockResolvedValue({
      ...activeUser,
      role: { name: 'member', scopes: [{ name: 'session:refresh' }] },
    });
    await request(app.getHttpServer())
      .get('/auth-test/refresh')
      .set('Authorization', `Bearer ${token('refresh')}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/auth-test/refresh')
      .set('Authorization', `Bearer ${token('access')}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/auth-default')
      .set('Authorization', `Bearer ${token('refresh')}`)
      .expect(401);
  });
});
