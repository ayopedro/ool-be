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
import { AuthController } from '../src/auth/auth.controller';
import { AccessController } from '../src/access/access.controller';
import { AccountLookupQueryDto, AssignRoleDto } from '../src/access/access.dto';
import { AuthEmailSettingsController } from '../src/messaging/auth-email-settings.controller';
import { AuthEmailSettingsDto } from '../src/messaging/auth-email-settings.dto';
import { NewsletterEmailSettingsController } from '../src/messaging/newsletter-email-settings.controller';
import { NewsletterEmailSettingsDto } from '../src/messaging/newsletter-email-settings.dto';
import { NewsletterController } from '../src/newsletter/newsletter.controller';
import { FellowshipsService } from '../src/fellowships/fellowships.service';
import {
  ChangePasswordDto,
  CompletePasswordDto,
  SignupDto,
} from '../src/auth/auth.dto';

for (const [method, types] of Object.entries({
  signup: [SignupDto],
  completeSignup: [CompletePasswordDto],
  resetPassword: [CompletePasswordDto],
  changePassword: [Object, ChangePasswordDto],
})) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    AuthController.prototype,
    method,
  );
  Reflect.defineMetadata(
    'design:paramtypes',
    [AuthEmailSettingsDto],
    AuthEmailSettingsController.prototype,
    'save',
  );
}
Reflect.defineMetadata(
  'design:paramtypes',
  [Object, String, AssignRoleDto],
  AccessController.prototype,
  'assign',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [AccountLookupQueryDto],
  AccessController.prototype,
  'users',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [NewsletterEmailSettingsDto],
  NewsletterEmailSettingsController.prototype,
  'save',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [String],
  NewsletterController.prototype,
  'cancel',
);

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
  roles: [{ name: 'member', scopes: [{ name: 'events:edit' }] }],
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
  const findUsers = vi.fn();
  const countUsers = vi.fn();
  const findSession = vi.fn();
  const findAuditEvents = vi.fn();
  const findProfiles = vi.fn();
  const transaction = vi.fn();
  const settingsFind = vi.fn();
  const settingsUpsert = vi.fn();
  const newsletterFind = vi.fn();
  const newsletterUpsert = vi.fn();
  const campaignFindMany = vi.fn();
  const campaignFindFirst = vi.fn();
  const createFellowship = vi.fn();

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
    vi.stubEnv(
      'SMTP_SETTINGS_ENCRYPTION_KEY',
      Buffer.alloc(32, 1).toString('base64'),
    );
    settingsFind.mockReset().mockResolvedValue(null);
    settingsUpsert.mockReset().mockImplementation(async ({ create }) => {
      settingsFind.mockResolvedValue(create);
      return create;
    });
    findUnique.mockReset().mockResolvedValue(activeUser);
    findUsers.mockReset().mockResolvedValue([]);
    countUsers.mockReset().mockResolvedValue(0);
    findSession.mockReset().mockResolvedValue({ id: 'session-1' });
    findAuditEvents.mockReset().mockResolvedValue([]);
    findProfiles.mockReset().mockResolvedValue([]);
    transaction.mockReset();
    newsletterFind.mockReset().mockResolvedValue(null);
    newsletterUpsert.mockReset().mockImplementation(async ({ create }) => {
      newsletterFind.mockResolvedValue(create);
      return create;
    });
    campaignFindMany.mockReset().mockResolvedValue([]);
    campaignFindFirst.mockReset().mockResolvedValue(null);
    createFellowship.mockReset().mockResolvedValue({ id: 'fellowship-1' });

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
        user: { findUnique, findMany: findUsers, count: countUsers },
        refreshSession: { findFirst: findSession },
        auditEvent: { findMany: findAuditEvents },
        permissionProfile: { findMany: findProfiles },
        scope: { findMany: vi.fn().mockResolvedValue([]) },
        authEmailSettings: { findUnique: settingsFind, upsert: settingsUpsert },
        newsletterEmailSettings: {
          findUnique: newsletterFind,
          upsert: newsletterUpsert,
        },
        newsletterCampaign: {
          findMany: campaignFindMany,
          findFirst: campaignFindFirst,
        },
        $transaction: transaction,
      })
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .overrideProvider(FellowshipsService)
      .useValue({ create: createFellowship })
      .overrideProvider(AuthTokenStore)
      .useValue({ hasSession: findSession })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  it('only lets admins with the fellowship creation scope create fellowships', async () => {
    const server = app.getHttpServer();
    const bearer = `Bearer ${token()}`;
    const scope = { name: 'fellowships:create' };
    const body = {
      name: 'Fellowship',
      description: 'Weekly gathering',
      area: 'North',
      meetingDayOfWeek: 2,
      meetingStartTime: '18:30',
      timezone: 'Europe/London',
      meetingMode: 'IN_PERSON',
    };

    await request(server).post('/fellowships').send(body).expect(401);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'member', scopes: [scope] }],
    });
    await request(server)
      .post('/fellowships')
      .set('Authorization', bearer)
      .send(body)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: { scopes: [] },
    });
    await request(server)
      .post('/fellowships')
      .set('Authorization', bearer)
      .send(body)
      .expect(403);
    expect(createFellowship).not.toHaveBeenCalled();

    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: { scopes: [scope] },
    });
    await request(server)
      .post('/fellowships')
      .set('Authorization', bearer)
      .send(body)
      .expect(201);
    expect(createFellowship).toHaveBeenCalledWith(body, activeUser.id);

    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      isSuperAdmin: true,
    });
    await request(server)
      .post('/fellowships')
      .set('Authorization', bearer)
      .send(body)
      .expect(201);
    expect(createFellowship).toHaveBeenCalledTimes(2);
  });

  it('restricts email settings to explicitly authorized admins and never returns keys', async () => {
    const bearer = `Bearer ${token()}`;
    const url = '/settings/auth-email';
    await request(app.getHttpServer()).get(url).expect(401);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'member', scopes: [{ name: 'email-settings:manage' }] }],
    });
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: { scopes: [] },
    });

    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: { scopes: [{ name: 'email-settings:manage' }] },
    });
    const dto = {
      from: 'admin@example.test',
      apiKey: 'a-secret',
    };
    await request(app.getHttpServer())
      .put(url)
      .set('Authorization', bearer)
      .send({ ...dto, apiKey: '' })
      .expect(400);
    await request(app.getHttpServer())
      .put(url)
      .set('Authorization', bearer)
      .send({ ...dto, from: 'Admin <admin@example.test>' })
      .expect(400);
    await request(app.getHttpServer())
      .put(url)
      .set('Authorization', bearer)
      .send({ ...dto, apiKey: null })
      .expect(400);
    const response = await request(app.getHttpServer())
      .put(url)
      .set('Authorization', bearer)
      .send(dto)
      .expect(200);
    expect(response.body.data).toMatchObject({
      source: 'saved',
      from: dto.from,
      apiKeyConfigured: true,
    });
    expect(JSON.stringify(response.body)).not.toContain(dto.apiKey);
    expect(JSON.stringify(settingsUpsert.mock.calls)).not.toContain(dto.apiKey);
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(200);
  });

  it('restricts newsletter settings and validates and redacts its write-only key', async () => {
    const url = '/settings/newsletter-email';
    const bearer = `Bearer ${token()}`;
    await request(app.getHttpServer()).get(url).expect(401);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'member', scopes: [{ name: 'email-settings:manage' }] }],
    });
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: { scopes: [] },
    });
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [{ name: 'email-settings:manage' }] }],
      permissionProfile: null,
    });
    transaction.mockImplementation(async (fn) =>
      fn({
        $executeRaw: vi.fn(),
        newsletterCampaign: { findFirst: campaignFindFirst },
        newsletterEmailSettings: {
          findUnique: newsletterFind,
          upsert: newsletterUpsert,
        },
      }),
    );
    const dto = {
      provider: 'resend',
      from: 'sender@example.test',
      apiKey: 'secret-key',
    };
    await request(app.getHttpServer())
      .put(url)
      .set('Authorization', bearer)
      .send({ ...dto, provider: 'invalid' })
      .expect(400);
    await request(app.getHttpServer())
      .put(url)
      .set('Authorization', bearer)
      .send({ ...dto, apiKey: null })
      .expect(400);
    const response = await request(app.getHttpServer())
      .put(url)
      .set('Authorization', bearer)
      .send(dto)
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data).toMatchObject({
      source: 'saved',
      provider: 'resend',
      from: dto.from,
      apiKeyConfigured: true,
      blockingCampaignIds: [],
    });
    expect(JSON.stringify(response.body)).not.toContain(dto.apiKey);
    expect(JSON.stringify(newsletterUpsert.mock.calls)).not.toContain(
      dto.apiKey,
    );
  });

  it('validates SMTP settings and redacts both credentials from the admin APIs', async () => {
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [{ name: 'email-settings:manage' }] }],
      permissionProfile: null,
    });
    transaction.mockImplementation(async (fn) =>
      fn({
        $executeRaw: vi.fn(),
        newsletterCampaign: { findFirst: campaignFindFirst },
        newsletterEmailSettings: {
          findUnique: newsletterFind,
          upsert: newsletterUpsert,
        },
      }),
    );
    const bearer = `Bearer ${token()}`;
    const dto = {
      provider: 'smtp',
      from: 'sender@example.test',
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      username: 'secret-user',
      password: 'secret-password',
    };
    for (const url of ['/settings/auth-email', '/settings/newsletter-email']) {
      await request(app.getHttpServer())
        .put(url)
        .set('Authorization', bearer)
        .send({ ...dto, port: 65536 })
        .expect(400);
      await request(app.getHttpServer())
        .put(url)
        .set('Authorization', bearer)
        .send({ ...dto, secure: 'false' })
        .expect(400);
      await request(app.getHttpServer())
        .put(url)
        .set('Authorization', bearer)
        .send({ ...dto, host: 'https://smtp.example.test' })
        .expect(400);
      const response = await request(app.getHttpServer())
        .put(url)
        .set('Authorization', bearer)
        .send(dto)
        .expect(200);
      expect(response.body.data).toMatchObject({
        provider: 'smtp',
        host: dto.host,
        port: 587,
        secure: false,
        usernameConfigured: true,
        passwordConfigured: true,
        apiKeyConfigured: false,
      });
      expect(JSON.stringify(response.body)).not.toContain('secret');
    }
    expect(JSON.stringify(settingsUpsert.mock.calls)).not.toContain('secret');
    expect(JSON.stringify(newsletterUpsert.mock.calls)).not.toContain('secret');
  });

  it('allows cancellation to admins with either email settings or newsletter permission only', async () => {
    const bearer = `Bearer ${token()}`;
    const url =
      '/newsletter/campaigns/0f6f7a7a-f125-4b13-986a-d6cb62a4aa91/cancel';
    await request(app.getHttpServer()).post(url).expect(401);
    for (const role of [
      { name: 'member', scopes: [{ name: 'email-settings:manage' }] },
      { name: 'admin', scopes: [] },
    ]) {
      findUnique.mockResolvedValue({
        ...activeUser,
        role,
        permissionProfile: null,
      });
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer)
        .expect(403);
    }
    transaction.mockImplementation(async (fn) =>
      fn({
        $executeRaw: vi.fn(),
        newsletterCampaign: {
          findUnique: vi.fn().mockResolvedValue({ cancelledAt: null }),
          update: vi.fn(),
        },
        newsletterDelivery: {
          findFirst: vi.fn().mockResolvedValue(null),
          updateMany: vi.fn(),
        },
      }),
    );
    for (const scope of ['email-settings:manage', 'newsletter:send']) {
      findUnique.mockResolvedValue({
        ...activeUser,
        roles: [{ name: 'admin', scopes: [{ name: scope }] }],
        permissionProfile: null,
      });
      const response = await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer)
        .expect(200);
      expect(response.body.data).toEqual({ cancelled: true });
    }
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

  it('grants future scoped routes to the super admin without accepting escalation input', async () => {
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      isSuperAdmin: true,
    });
    const bearer = `Bearer ${token()}`;
    await request(app.getHttpServer())
      .get('/auth-test/controller-scope')
      .set('Authorization', bearer)
      .expect(200);
    for (const body of [
      { role: 'super_admin' },
      { role: 'member', isSuperAdmin: true },
    ]) {
      await request(app.getHttpServer())
        .patch('/access/users/0473eec5-241e-47cf-b924-c7b61492782a/role')
        .set('Authorization', bearer)
        .send(body)
        .expect(400);
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('uses admin profile scopes instead of shared role scopes and requires admin for access management', async () => {
    const bearer = `Bearer ${token()}`;
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'member', scopes: [{ name: 'access:read' }] }],
    });

    await request(app.getHttpServer())
      .get('/access/profiles')
      .set('Authorization', bearer)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [
        {
          name: 'admin',
          scopes: [{ name: 'access:read' }, { name: 'events:edit' }],
        },
      ],
      permissionProfile: { scopes: [] },
    });
    await request(app.getHttpServer())
      .get('/access/profiles')
      .set('Authorization', bearer)
      .expect(403);
    await request(app.getHttpServer())
      .get('/auth-test/identity')
      .set('Authorization', bearer)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: {
        scopes: [{ name: 'access:read' }, { name: 'events:edit' }],
      },
    });
    await request(app.getHttpServer())
      .get('/access/profiles')
      .set('Authorization', bearer)
      .expect(200);
    await request(app.getHttpServer())
      .get('/auth-test/identity')
      .set('Authorization', bearer)
      .expect(200);
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', bearer)
      .expect(200);
    expect(me.body.data.scopes).toEqual(['access:read', 'events:edit']);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [{ name: 'access:read' }] }],
      permissionProfile: null,
    });
    await request(app.getHttpServer())
      .get('/access/profiles')
      .set('Authorization', bearer)
      .expect(200);
  });

  it('requires an admin and validates access-management write bodies', async () => {
    const bearer = `Bearer ${token()}`;
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'member', scopes: [{ name: 'access:manage' }] }],
    });
    await request(app.getHttpServer())
      .post('/access/profiles')
      .set('Authorization', bearer)
      .send({ name: 'Events', scopeIds: [] })
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [{ name: 'access:manage' }] }],
    });
    await request(app.getHttpServer())
      .post('/access/profiles')
      .set('Authorization', bearer)
      .send({ name: 'Events', scopeIds: ['not-a-uuid'] })
      .expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('restricts account lookup to access managers and validates its query', async () => {
    const bearer = `Bearer ${token()}`;
    const url = '/access/users?search=person';
    await request(app.getHttpServer()).get(url).expect(401);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'member', scopes: [{ name: 'access:manage' }] }],
    });
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [{ name: 'access:read' }] }],
    });
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(403);
    expect(findUsers).not.toHaveBeenCalled();

    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [{ name: 'access:manage' }] }],
    });
    for (const query of [
      `?search=${'a'.repeat(101)}`,
      '?search=person&page=0',
      '?search=person&page=21474837',
      '?search=person&pageSize=101',
      '?search=person&unexpected=value',
    ]) {
      await request(app.getHttpServer())
        .get(`/access/users${query}`)
        .set('Authorization', bearer)
        .expect(400);
    }
    expect(findUsers).not.toHaveBeenCalled();
    findUsers.mockResolvedValueOnce([
      {
        id: 'account-id',
        email: 'person@example.test',
        member: null,
        roles: [{ name: 'member' }],
        permissionProfile: null,
      },
    ]);
    countUsers.mockResolvedValueOnce(1);
    const response = await request(app.getHttpServer())
      .get('/access/users?search=%20person%20')
      .set('Authorization', bearer)
      .expect(200);
    expect(response.body).toEqual({
      message: 'Success',
      data: {
        data: [
          {
            id: 'account-id',
            email: 'person@example.test',
            firstName: null,
            lastName: null,
            role: 'member',
            permissionProfile: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      },
    });
    expect(findUsers).toHaveBeenCalledOnce();
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [] }],
      isSuperAdmin: true,
    });
    await request(app.getHttpServer())
      .get(url)
      .set('Authorization', bearer)
      .expect(200);
  });

  it('rejects overlong names and weak passwords at authentication endpoints', async () => {
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({
        email: 'person@example.test',
        firstName: 'a'.repeat(31),
        lastName: 'Valid',
      })
      .expect(400);
    for (const path of ['/auth/signup/complete', '/auth/password/reset']) {
      for (const password of ['short1', 'no digits here', 'Password1!'])
        await request(app.getHttpServer())
          .post(path)
          .send({ token: 'token', password })
          .expect(400);
    }
    await request(app.getHttpServer())
      .post('/auth/password/change')
      .set('Authorization', `Bearer ${token()}`)
      .send({ currentPassword: 'existing', newPassword: 'Password1!' })
      .expect(400);
  });

  it('restricts audit records to audit:read and validates pagination', async () => {
    await request(app.getHttpServer()).get('/audit').expect(401);
    await request(app.getHttpServer())
      .get('/audit')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'auditor', scopes: [{ name: 'audit:read' }] }],
    });
    await request(app.getHttpServer())
      .get('/audit')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'admin', scopes: [{ name: 'audit:read' }] }],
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
      roles: [{ name: 'member', scopes: [{ name: 'all' }] }],
    });
    await request(app.getHttpServer())
      .get('/auth-test/identity')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
  });

  it('uses the refresh secret and type only on refresh routes', async () => {
    findUnique.mockResolvedValue({
      ...activeUser,
      roles: [{ name: 'member', scopes: [{ name: 'session:refresh' }] }],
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
