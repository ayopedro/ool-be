import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { AUTH_PURPOSE } from '../auth/auth.constants';
import type { AuthTokenStore } from '../auth/auth-token.store';
import type { AppConfig } from '../config/configuration';
import type { PrismaService } from '../database/prisma.service';
import { AuthEmailProcessor } from './auth-email.processor';
import type { MessagingService } from './messaging.service';

describe('authentication email routing', () => {
  it.each([
    [AUTH_PURPOSE.VERIFY_EMAIL, 'Verify your email'],
    [AUTH_PURPOSE.PASSWORD_RESET, 'Reset your password'],
  ])('sends %s through authentication transport', async (purpose, subject) => {
    const tokens = {
      getChallenge: vi
        .fn()
        .mockResolvedValue({ id: 'challenge', userId: 'user', purpose }),
      setCode: vi.fn().mockResolvedValue(true),
    };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ email: 'user@example.test' }),
      },
    };
    const messaging = {
      sendAuth: vi.fn().mockResolvedValue(undefined),
      send: vi.fn(),
    };
    const config = new ConfigService({
      auth: { codeSecret: 'test-secret' },
    }) as ConfigService<AppConfig, true>;
    const processor = new AuthEmailProcessor(
      prisma as unknown as PrismaService,
      config,
      messaging as unknown as MessagingService,
      tokens as unknown as AuthTokenStore,
    );
    await processor.process({ data: { challengeId: 'challenge' } } as Job<{
      challengeId: string;
    }>);
    expect(messaging.sendAuth).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'user@example.test', subject }),
    );
    expect(messaging.send).not.toHaveBeenCalled();
    expect(tokens.setCode.mock.calls[0][1]).not.toMatch(/^\d{6}$/);
  });
});
