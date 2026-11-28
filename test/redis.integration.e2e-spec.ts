import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { INestApplication, Injectable } from '@nestjs/common';
import { Interval, SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { createKeyv } from '@keyv/redis';
import { Queue, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { CacheService } from '../src/cache/cache.service';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

const redisUrl = process.env.TEST_REDIS_URL;

@Injectable()
class TestSchedule {
  ticks = 0;

  @Interval(25)
  tick() {
    this.ticks++;
  }
}

describe.skipIf(!redisUrl)('Redis infrastructure', () => {
  const queueName = `integration-${randomUUID()}`;
  let app: INestApplication;
  let cache: CacheService;
  let queue: Queue;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    vi.stubEnv('REDIS_URL', redisUrl);
    const module = await Test.createTestingModule({
      imports: [AppModule, BullModule.registerQueue({ name: queueName })],
      providers: [TestSchedule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    await app.init();
    cache = app.get(CacheService);
    queue = app.get(getQueueToken(queueName));
  });

  afterAll(async () => {
    if (queue) {
      await queue.obliterate({ force: true });
    }
    if (app) {
      await app.close();
    }
    vi.unstubAllEnvs();
  });

  it('shares cached values through Redis and expires them', async () => {
    const key = `integration-${randomUUID()}`;
    const reader = createKeyv(redisUrl);
    try {
      await cache.set(key, { value: 'shared' }, 1000);
      expect(await reader.get(key)).toEqual({ value: 'shared' });
      expect(await cache.get(key)).toEqual({ value: 'shared' });
      await cache.delete(key);
      expect(await reader.get(key)).toBeUndefined();

      await cache.set(key, 'expires', 50);
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(await cache.get(key)).toBeUndefined();
    } finally {
      await reader.disconnect();
    }
  });

  it('processes a queue job using the configured Redis connection', async () => {
    const worker = new Worker(queueName, async (job) => job.data.value, {
      connection: { url: redisUrl },
    });
    try {
      await worker.waitUntilReady();
      const completed = new Promise<string>((resolve, reject) => {
        worker.once('completed', (_job, result: string) => resolve(result));
        worker.once('error', reject);
      });
      await queue.add('test', { value: 'processed' });
      await expect(completed).resolves.toBe('processed');
    } finally {
      await worker.close();
    }
  }, 10000);

  it('runs scheduled work and exposes the scheduler registry', async () => {
    expect(app.get(SchedulerRegistry)).toBeInstanceOf(SchedulerRegistry);
    await vi.waitFor(() =>
      expect(app.get(TestSchedule).ticks).toBeGreaterThan(0),
    );
  });
});
