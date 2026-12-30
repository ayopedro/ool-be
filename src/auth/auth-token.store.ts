import { Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { AppConfig } from '../config/configuration';
import { REFRESH_TTL_SECONDS, type AuthPurpose } from './auth.constants';

const CODE_TTL_MS = 600_000;
const PENDING_CHALLENGE_TTL_MS = 24 * 60 * 60 * 1000;
const COOLDOWN_MS = 60_000;
const MAX_ATTEMPTS = 5;
// However they space them out, an address gets at most this many codes of one kind an hour.
export const CODES_PER_HOUR = 5;
const CODE_WINDOW_MS = 60 * 60 * 1000;

/** Whether a new code was started, or why not. */
export type ChallengeResult = 'created' | 'cooldown' | 'hourly-limit';

interface Challenge {
  userId: string;
  purpose: AuthPurpose;
  id: string;
}

interface Continuation {
  userId: string;
  purpose: AuthPurpose;
  version: number;
}

export class AuthTokenStore implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(config: ConfigService<AppConfig, true>) {
    this.redis = new Redis(config.get('redis.url', { infer: true }), {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    const logger = new Logger(AuthTokenStore.name);
    this.redis.on('error', (error) => logger.error(error.message));
  }

  async onModuleDestroy() {
    if (this.redis.status !== 'wait' && this.redis.status !== 'end') {
      await this.redis.quit();
    }
  }

  private challengeKey(userId: string, purpose: AuthPurpose) {
    return `auth:challenge:${purpose}:${userId}`;
  }

  private sessionKey(userId: string, id: string) {
    return `auth:session:${userId}:${id}`;
  }

  async createChallenge(
    userId: string,
    purpose: AuthPurpose,
    id: string,
    version: number,
  ): Promise<ChallengeResult> {
    const result = await this.redis.eval(
      `if tonumber(redis.call('GET', KEYS[4]) or '0') >= tonumber(ARGV[6]) then return 2 end
       if not redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2], 'NX') then return 0 end
       if redis.call('INCR', KEYS[4]) == 1 then redis.call('PEXPIRE', KEYS[4], ARGV[7]) end
       redis.call('SET', KEYS[2], ARGV[3], 'PX', ARGV[4])
       redis.call('DEL', KEYS[3])
       redis.call('HSET', KEYS[3], 'id', ARGV[1], 'version', ARGV[5], 'attempts', '0')
       redis.call('PEXPIRE', KEYS[3], ARGV[4])
       return 1`,
      4,
      `auth:cooldown:${purpose}:${userId}`,
      `auth:challenge-id:${id}`,
      this.challengeKey(userId, purpose),
      `auth:sent:${purpose}:${userId}`,
      id,
      COOLDOWN_MS,
      JSON.stringify({ userId, purpose }),
      PENDING_CHALLENGE_TTL_MS,
      version,
      CODES_PER_HOUR,
      CODE_WINDOW_MS,
    );
    return result === 1
      ? 'created'
      : result === 2
        ? 'hourly-limit'
        : 'cooldown';
  }

  async discardChallenge(userId: string, purpose: AuthPurpose, id: string) {
    await this.redis.eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]) end
       if redis.call('HGET', KEYS[2], 'id') == ARGV[1] then redis.call('DEL', KEYS[2]) end
       redis.call('DEL', KEYS[3])`,
      3,
      `auth:cooldown:${purpose}:${userId}`,
      this.challengeKey(userId, purpose),
      `auth:challenge-id:${id}`,
      id,
    );
  }

  async getChallenge(id: string): Promise<Challenge | null> {
    const value = await this.redis.get(`auth:challenge-id:${id}`);
    if (!value) return null;
    const data: { userId: string; purpose: AuthPurpose } = JSON.parse(value);
    return { ...data, id };
  }

  async setCode(challenge: Challenge, hash: string): Promise<boolean> {
    const result = await this.redis.eval(
      `if redis.call('HGET', KEYS[1], 'id') ~= ARGV[1] then return 0 end
       redis.call('HSET', KEYS[1], 'codeHash', ARGV[2], 'attempts', '0')
       redis.call('PEXPIRE', KEYS[1], ARGV[3])
       redis.call('PEXPIRE', KEYS[2], ARGV[3])
       return 1`,
      2,
      this.challengeKey(challenge.userId, challenge.purpose),
      `auth:challenge-id:${challenge.id}`,
      challenge.id,
      hash,
      CODE_TTL_MS,
    );
    return result === 1;
  }

  async currentChallengeId(
    userId: string,
    purpose: AuthPurpose,
  ): Promise<string | null> {
    return this.redis.hget(this.challengeKey(userId, purpose), 'id');
  }

  async claimCode(
    userId: string,
    purpose: AuthPurpose,
    id: string,
    codeHash: string,
    version: number,
    tokenHash: string,
  ) {
    const result = await this.redis.eval(
      `if redis.call('HGET', KEYS[1], 'id') ~= ARGV[1] or
          redis.call('HGET', KEYS[1], 'version') ~= ARGV[3] then return 0 end
       local attempts = tonumber(redis.call('HGET', KEYS[1], 'attempts') or '0')
       if attempts >= tonumber(ARGV[4]) then return 0 end
       if redis.call('HGET', KEYS[1], 'codeHash') ~= ARGV[2] then
         redis.call('HINCRBY', KEYS[1], 'attempts', 1)
         return 0
       end
       redis.call('DEL', KEYS[1], KEYS[2])
       local previous = redis.call('GET', KEYS[3])
       if previous then redis.call('DEL', 'auth:continuation:' .. previous) end
       redis.call('SET', KEYS[3], ARGV[5], 'PX', ARGV[6])
       redis.call('SET', KEYS[4], ARGV[7], 'PX', ARGV[6])
       return 1`,
      4,
      this.challengeKey(userId, purpose),
      `auth:challenge-id:${id}`,
      `auth:continuation-current:${purpose}:${userId}`,
      `auth:continuation:${tokenHash}`,
      id,
      codeHash,
      version,
      MAX_ATTEMPTS,
      tokenHash,
      CODE_TTL_MS,
      JSON.stringify({ userId, purpose, version }),
    );
    return result === 1;
  }

  async consumeContinuation(
    tokenHash: string,
    purpose: AuthPurpose,
  ): Promise<Continuation | null> {
    const result = await this.redis.eval(
      `local value = redis.call('GET', KEYS[1])
       if not value then return nil end
       local data = cjson.decode(value)
       if data.purpose ~= ARGV[1] then return nil end
       redis.call('DEL', KEYS[1])
       local current = 'auth:continuation-current:' .. data.purpose .. ':' .. data.userId
       if redis.call('GET', current) == ARGV[2] then redis.call('DEL', current) end
       return value`,
      1,
      `auth:continuation:${tokenHash}`,
      purpose,
      tokenHash,
    );
    return typeof result === 'string' ? JSON.parse(result) : null;
  }

  async createSession(userId: string, id: string, tokenHash: string) {
    await this.redis.set(
      this.sessionKey(userId, id),
      tokenHash,
      'EX',
      REFRESH_TTL_SECONDS,
    );
  }

  async hasSession(userId: string, id: string, tokenHash: string) {
    return (await this.redis.get(this.sessionKey(userId, id))) === tokenHash;
  }

  async rotateSession(
    userId: string,
    id: string,
    previousHash: string,
    nextHash: string,
  ) {
    const result = await this.redis.eval(
      `if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
       redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
       return 1`,
      1,
      this.sessionKey(userId, id),
      previousHash,
      nextHash,
      REFRESH_TTL_SECONDS,
    );
    return result === 1;
  }

  async deleteSession(userId: string, id: string, tokenHash: string) {
    const result = await this.redis.eval(
      `if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
       return redis.call('DEL', KEYS[1])`,
      1,
      this.sessionKey(userId, id),
      tokenHash,
    );
    return result === 1;
  }
}
