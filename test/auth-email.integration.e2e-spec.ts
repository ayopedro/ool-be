import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AppUtilities } from '../src/common/app.utilities';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AUTH_PURPOSE } from '../src/auth/auth.constants';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { MessageQueueService } from '../src/messaging/message-queue.service';
import { MessagingService } from '../src/messaging/messaging.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;

Reflect.defineMetadata(
  'design:paramtypes',
  [PrismaService, ConfigService, MessagingService, AuthTokenStore],
  AuthEmailProcessor,
);

describe.skipIf(!databaseUrl || !redisUrl)(
  'auth email worker with Redis',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let email: string;
    let redis: Redis;

    beforeEach(() => {
      email = `worker-${randomUUID()}@example.test`;
      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('REDIS_URL', redisUrl);
      vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
      vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
      vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      redis = new Redis(redisUrl!);
    });

    afterEach(async () => {
      if (app) await app.close();
      if (redis) await redis.quit();
      if (prisma) {
        await prisma.user.deleteMany({ where: { email } });
        await prisma.$disconnect();
      }
      vi.unstubAllEnvs();
    });

    it('retries failed delivery and saves only the hashed code', async () => {
      let delivered: (message: { to: string; text: string }) => void;
      const sent = new Promise<{ to: string; text: string }>((resolve) => {
        delivered = resolve;
      });
      const send = vi
        .fn()
        .mockRejectedValueOnce(new Error('temporary provider failure'))
        .mockImplementationOnce(async (message: { to: string; text: string }) =>
          delivered(message),
        );
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .overrideProvider(MessagingService)
        .useValue({ sendAuth: send })
        .compile();
      app = module.createNestApplication();
      await app.init();
      const user = await prisma.user.create({
        data: { email, roles: { connect: { name: 'member' } } },
      });
      const challengeId = randomUUID();
      await app
        .get(AuthTokenStore)
        .createChallenge(
          user.id,
          AUTH_PURPOSE.VERIFY_EMAIL,
          challengeId,
          user.tokenVersion,
        );
      await app.get(MessageQueueService).queueCode(challengeId);
      const message = await sent;
      expect(message.to).toBe(email);
      expect(send).toHaveBeenCalledTimes(2);
      const code = message.text.match(/\b\d{6}\b/)?.[0];
      expect(code).toBeDefined();
      const codeHash = await redis.hget(
        `auth:challenge:${AUTH_PURPOSE.VERIFY_EMAIL}:${user.id}`,
        'codeHash',
      );
      expect(codeHash).toBe(
        AppUtilities.hashVerificationCode(
          challengeId,
          code!,
          'test-code-secret',
        ),
      );
      expect(codeHash).not.toContain(code);
    }, 15_000);
  },
);
