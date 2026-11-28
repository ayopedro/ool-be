import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { CounsellingController } from '../src/counselling/counselling.controller';
import {
  CreateCounsellingRequestDto,
  ListCounsellingRequestsDto,
} from '../src/counselling/counselling.dto';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

Reflect.defineMetadata(
  'design:paramtypes',
  [CreateCounsellingRequestDto],
  CounsellingController.prototype,
  'create',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [Object, ListCounsellingRequestsDto],
  CounsellingController.prototype,
  'list',
);

const secret = 'test-access-secret';
const bearer = `Bearer ${sign({ sub: 'user-1', type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
const user = {
  id: 'user-1',
  email: 'admin@example.test',
  isActive: true,
  emailVerified: true,
  isSuspended: false,
  tokenVersion: 0,
  role: { name: 'admin', scopes: [] },
  permissionProfile: null,
  member: null,
};

describe('counselling requests (e2e)', () => {
  let app: INestApplication;
  const findUser = vi.fn();
  const create = vi.fn();
  const findMany = vi.fn();

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', secret);
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    findUser.mockReset().mockResolvedValue(user);
    create.mockReset().mockResolvedValue({});
    findMany.mockReset().mockResolvedValue([]);

    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        user: { findUnique: findUser },
        scope: {
          findMany: vi
            .fn()
            .mockResolvedValue([
              { name: 'events:write' },
              { name: 'counselling:read' },
            ]),
        },
        counsellingRequest: { create, findMany },
      })
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .overrideProvider(AuthTokenStore)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('accepts anonymous requests with minimal contact information', async () => {
    await request(app.getHttpServer())
      .post('/counselling/requests')
      .send({
        email: ' person@example.test ',
        name: ' Person ',
        message: ' Please contact me ',
      })
      .expect(202, { message: 'Success', data: null });
    expect(create).toHaveBeenCalledWith({
      data: {
        email: 'person@example.test',
        name: 'Person',
        message: 'Please contact me',
      },
    });
    await request(app.getHttpServer())
      .post('/counselling/requests')
      .send({ email: 'person@example.test' })
      .expect(202);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid or extra fields', async () => {
    for (const body of [
      { email: 'bad' },
      { email: 'person@example.test', message: '   ' },
      { email: 'person@example.test', name: null },
      { email: 'person@example.test', message: 'x'.repeat(2001) },
      { email: 'person@example.test', extra: 'unexpected' },
    ]) {
      await request(app.getHttpServer())
        .post('/counselling/requests')
        .send(body)
        .expect(400);
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('throttles anonymous submissions, including invalid attempts', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/counselling/requests')
        .send({ email: 'bad' })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post('/counselling/requests')
      .send({ email: 'person@example.test' })
      .expect(429);
    expect(create).not.toHaveBeenCalled();
  });

  it('requires an explicitly scoped admin profile and never accepts shared role scopes', async () => {
    await request(app.getHttpServer()).get('/counselling/requests').expect(401);
    for (const candidate of [
      user,
      {
        ...user,
        role: { name: 'admin', scopes: [{ name: 'counselling:read' }] },
      },
      { ...user, permissionProfile: { scopes: [{ name: 'other' }] } },
      {
        ...user,
        role: { name: 'member', scopes: [{ name: 'counselling:read' }] },
        permissionProfile: { scopes: [{ name: 'counselling:read' }] },
      },
    ]) {
      findUser.mockResolvedValue(candidate);
      await request(app.getHttpServer())
        .get('/counselling/requests')
        .set('Authorization', bearer)
        .expect(403);
    }
    expect(findMany).not.toHaveBeenCalled();
    findUser.mockResolvedValue({
      ...user,
      role: { name: 'admin', scopes: [{ name: 'counselling:read' }] },
    });
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', bearer)
      .expect(200);
    expect(me.body.data.scopes).not.toContain('counselling:read');
  });

  it('returns paginated requests to explicitly authorized staff and exposes their capability', async () => {
    findUser.mockResolvedValue({
      ...user,
      permissionProfile: { scopes: [{ name: 'counselling:read' }] },
    });

    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', bearer)
      .expect(200);
    expect(me.body.data.scopes).toContain('counselling:read');
    const items = [
      {
        id: '1',
        email: 'person@example.test',
        name: null,
        message: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: '2',
        email: 'other@example.test',
        name: null,
        message: null,
        createdAt: new Date('2025-01-01T00:00:00Z'),
      },
    ];
    findMany.mockResolvedValue(items);
    const response = await request(app.getHttpServer())
      .get('/counselling/requests?offset=2&limit=1')
      .set('Authorization', bearer)
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data).toEqual({
      items: [{ ...items[0], createdAt: '2026-01-01T00:00:00.000Z' }],
      nextOffset: 3,
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 2, take: 2 }),
    );
    await request(app.getHttpServer())
      .get('/counselling/requests?limit=101')
      .set('Authorization', bearer)
      .expect(400);
  });

  it('grants the super admin counselling access without a profile', async () => {
    findUser.mockResolvedValue({ ...user, isSuperAdmin: true });
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', bearer)
      .expect(200);
    expect(me.body.data).toMatchObject({
      isSuperAdmin: true,
      scopes: ['events:write', 'counselling:read'],
    });
    await request(app.getHttpServer())
      .get('/counselling/requests')
      .set('Authorization', bearer)
      .expect(200);
    findUser.mockResolvedValue({
      ...user,
      isSuperAdmin: true,
      permissionProfile: { scopes: [{ name: 'counselling:read' }] },
    });
    await request(app.getHttpServer())
      .get('/counselling/requests')
      .set('Authorization', bearer)
      .expect(200);
  });

  it('does not log submitted content when persistence fails', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    create.mockRejectedValue(new Error('person@example.test secret content'));
    await request(app.getHttpServer())
      .post('/counselling/requests')
      .send({ email: 'person@example.test', message: 'secret content' })
      .expect(500);
    expect(JSON.stringify(log.mock.calls)).not.toContain('person@example.test');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret content');
  });
});
