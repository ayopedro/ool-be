import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { PrismaService } from '../src/database/prisma.service';
import { LivestreamSettingsController } from '../src/livestream/livestream-settings.controller';
import { LivestreamSettingsDto } from '../src/livestream/livestream-settings.dto';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

Reflect.defineMetadata(
  'design:paramtypes',
  [LivestreamSettingsDto],
  LivestreamSettingsController.prototype,
  'save',
);

const userId = '8d1ba26f-d08f-4f4f-9f8c-f2f58ce914a1';
const bearer = `Bearer ${sign({ sub: userId, type: 'access', ver: 0 }, 'test-access-secret', { expiresIn: '5m' })}`;
const path = '/settings/livestream';

describe('livestream settings', () => {
  let app: INestApplication;
  let saved: { url: string; enabled: boolean } | null;
  let role: string;
  let scopes: { name: string }[];
  const upsert = vi.fn(async ({ create, update }) => {
    saved = saved ? update : { url: create.url, enabled: create.enabled };
    return saved;
  });
  const createAudit = vi.fn().mockResolvedValue({});

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    saved = null;
    role = 'admin';
    scopes = [{ name: 'livestream:manage' }];
    vi.clearAllMocks();

    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        user: {
          findUnique: vi.fn(async () => ({
            id: userId,
            isActive: true,
            emailVerified: true,
            isSuspended: false,
            tokenVersion: 0,
            roles: [{ name: role, scopes }],
            permissionProfile: null,
          })),
        },
        livestreamSettings: {
          findUnique: vi.fn(async () => saved),
          upsert,
        },
        auditEvent: { create: createAudit },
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
    vi.unstubAllEnvs();
  });

  it('returns defaults publicly and persists updates, including a disabled URL', async () => {
    const initial = await request(app.getHttpServer()).get(path).expect(200);
    expect(initial.headers['cache-control']).toBe('no-store');
    expect(initial.body).toEqual({
      message: 'Success',
      data: { url: '', enabled: false },
    });

    const settings = { url: 'https://example.com/live', enabled: true };
    const response = await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send(settings)
      .expect(200);
    expect(response.body).toEqual({ message: 'Success', data: settings });
    expect(
      (await request(app.getHttpServer()).get(path).expect(200)).body.data,
    ).toEqual(settings);

    const disabled = { ...settings, enabled: false };
    await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send(disabled)
      .expect(200);
    expect(
      (await request(app.getHttpServer()).get(path).expect(200)).body.data,
    ).toEqual(disabled);
    await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send({ url: '', enabled: false })
      .expect(200);
    expect(createAudit).toHaveBeenCalledTimes(3);
    expect(createAudit).toHaveBeenCalledWith({
      data: { action: 'livestream_settings_update', userId },
    });
  });

  it('requires authentication, the scope and the admin role', async () => {
    const settings = { url: 'https://example.com/live', enabled: true };
    await request(app.getHttpServer()).put(path).send(settings).expect(401);
    scopes = [];
    await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send(settings)
      .expect(403);
    role = 'member';
    scopes = [{ name: 'livestream:manage' }];
    await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send(settings)
      .expect(403);
    expect(upsert).not.toHaveBeenCalled();
    expect(createAudit).not.toHaveBeenCalled();
  });

  it('rejects missing, invalid, and unexpected settings', async () => {
    for (const body of [
      {},
      { url: '', enabled: true },
      { url: 'not-a-url', enabled: false },
      { url: 'ftp://example.com/live', enabled: true },
      { url: null, enabled: false },
      { url: 'https://example.com/live', enabled: 'true' },
      { url: `https://example.com/${'a'.repeat(2048)}`, enabled: true },
      { url: '', enabled: false, extra: true },
    ]) {
      await request(app.getHttpServer())
        .put(path)
        .set('Authorization', bearer)
        .send(body)
        .expect(400);
    }
    expect(upsert).not.toHaveBeenCalled();
  });
});
