import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../config/configuration';
import { AUTH_PURPOSE } from './auth.constants';
import { AuthTokenStore, CODES_PER_HOUR } from './auth-token.store';

// Runs against a real Redis when TEST_REDIS_URL is set, since the limits live in Lua scripts.
const url = process.env.TEST_REDIS_URL;

describe.skipIf(!url)('AuthTokenStore code limits', () => {
  let redis: Redis;
  let store: AuthTokenStore;

  beforeAll(() => {
    redis = new Redis(url!);
    store = new AuthTokenStore({
      get: () => url,
    } as unknown as ConfigService<AppConfig, true>);
  });

  afterAll(async () => {
    await store.onModuleDestroy();
    await redis.quit();
  });

  it('waits a minute between codes, and sends an address at most a few an hour', async () => {
    const userId = randomUUID();
    const start = () =>
      store.createChallenge(userId, AUTH_PURPOSE.VERIFY_EMAIL, randomUUID(), 0);
    const cooldown = `auth:cooldown:${AUTH_PURPOSE.VERIFY_EMAIL}:${userId}`;

    await expect(start()).resolves.toBe('created');
    await expect(start()).resolves.toBe('cooldown');
    for (let sent = 1; sent < CODES_PER_HOUR; sent++) {
      await redis.del(cooldown); // as if a minute had passed
      await expect(start()).resolves.toBe('created');
    }
    await redis.del(cooldown);
    await expect(start()).resolves.toBe('hourly-limit');
    // A refused request doesn't start a wait or count towards the limit.
    expect(await redis.exists(cooldown)).toBe(0);
    expect(
      Number(
        await redis.get(`auth:sent:${AUTH_PURPOSE.VERIFY_EMAIL}:${userId}`),
      ),
    ).toBe(CODES_PER_HOUR);
    expect(
      await redis.pttl(`auth:sent:${AUTH_PURPOSE.VERIFY_EMAIL}:${userId}`),
    ).toBeGreaterThan(59 * 60 * 1000);
    // Password resets are counted separately.
    await expect(
      store.createChallenge(
        userId,
        AUTH_PURPOSE.PASSWORD_RESET,
        randomUUID(),
        0,
      ),
    ).resolves.toBe('created');
  });
});
