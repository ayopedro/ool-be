import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { PrismaService } from '../src/database/prisma.service';
import { FeedController } from '../src/feed/feed.controller';
import { SetReactionDto } from '../src/feed/feed.dto';
import { FeedService } from '../src/feed/feed.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

Reflect.defineMetadata(
  'design:paramtypes',
  [Object, String, String, SetReactionDto],
  FeedController.prototype,
  'addReaction',
);

const userId = '8d1ba26f-d08f-4f4f-9f8c-f2f58ce914a1';
const postId = '151f83eb-468b-4fc7-a968-07bb25e27e16';
const bearer = `Bearer ${sign({ sub: userId, type: 'access', ver: 0 }, 'test-access-secret', { expiresIn: '5m' })}`;
const path = `/feed/items/MEMBER_POST/${postId}/reaction`;

describe('feed reaction endpoints', () => {
  let app: INestApplication;
  const setReaction = vi.fn();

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
    vi.resetAllMocks();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: userId,
            isActive: true,
            emailVerified: true,
            isSuspended: false,
            tokenVersion: 0,
            roles: [{ name: 'member', scopes: [] }],
            permissionProfile: null,
          }),
        },
      })
      .overrideProvider(FeedService)
      .useValue({ setReaction })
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

  it('authenticates, validates, sets, switches and removes reactions', async () => {
    await request(app.getHttpServer())
      .put(path)
      .send({ reaction: 'LIKE' })
      .expect(401);
    await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send({ reaction: 'invalid' })
      .expect(400);
    await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .put(`/feed/items/UNKNOWN/${postId}/reaction`)
      .set('Authorization', bearer)
      .send({ reaction: 'LIKE' })
      .expect(400);
    const result = await request(app.getHttpServer())
      .put(path)
      .set('Authorization', bearer)
      .send({ reaction: 'LOVE' })
      .expect(200);
    expect(result.body.data).toBeNull();
    expect(setReaction).toHaveBeenLastCalledWith(
      userId,
      'MEMBER_POST',
      postId,
      'LOVE',
    );
    const removed = await request(app.getHttpServer())
      .delete(path)
      .set('Authorization', bearer)
      .expect(200);
    expect(removed.body.data).toBeNull();
    expect(setReaction).toHaveBeenLastCalledWith(
      userId,
      'MEMBER_POST',
      postId,
      null,
    );
  });
});
