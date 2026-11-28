import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { OAuth2Client } from 'google-auth-library';
import * as argon2 from 'argon2';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthFlowService } from '../auth/auth-flow.service';
import { AuthService } from '../auth/auth.service';
import { AuthTokenStore } from '../auth/auth-token.store';
import { AUTH_PURPOSE } from '../auth/auth.constants';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import { MessageQueueService } from '../messaging/message-queue.service';
import { AuditService } from './audit.service';

describe('authentication audit events', () => {
  const record = vi.fn().mockResolvedValue(undefined);
  const findUnique = vi.fn();
  const updateMany = vi.fn();
  const createSession = vi.fn();
  const deleteSession = vi.fn();
  const consumeContinuation = vi.fn();
  const verifyIdToken = vi.fn();
  let auth: AuthService;
  let flows: AuthFlowService;

  beforeEach(async () => {
    vi.clearAllMocks();
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: AuthService,
          useFactory: (
            prisma: PrismaService,
            jwt: JwtService,
            config: ConfigService<AppConfig, true>,
            google: OAuth2Client,
            tokens: AuthTokenStore,
            audit: AuditService,
          ) => new AuthService(prisma, jwt, config, google, tokens, audit),
          inject: [
            PrismaService,
            JwtService,
            ConfigService,
            OAuth2Client,
            AuthTokenStore,
            AuditService,
          ],
        },
        {
          provide: AuthFlowService,
          useFactory: (
            prisma: PrismaService,
            messages: MessageQueueService,
            config: ConfigService<AppConfig, true>,
            tokens: AuthTokenStore,
            audit: AuditService,
          ) => new AuthFlowService(prisma, messages, config, tokens, audit),
          inject: [
            PrismaService,
            MessageQueueService,
            ConfigService,
            AuthTokenStore,
            AuditService,
          ],
        },
        {
          provide: PrismaService,
          useValue: { user: { findUnique, updateMany } },
        },
        {
          provide: JwtService,
          useValue: { signAsync: vi.fn().mockResolvedValue('token') },
        },
        {
          provide: ConfigService,
          useValue: { get: vi.fn().mockReturnValue('secret') },
        },
        { provide: OAuth2Client, useValue: { verifyIdToken } },
        {
          provide: AuthTokenStore,
          useValue: { createSession, deleteSession, consumeContinuation },
        },
        { provide: MessageQueueService, useValue: {} },
        { provide: AuditService, useValue: { record } },
        { provide: Logger, useValue: {} },
      ],
    }).compile();
    auth = module.get(AuthService);
    flows = module.get(AuthFlowService);
    await auth.onModuleInit();
  });

  it('records successful password and Google login and logout, but not failures', async () => {
    const user = {
      id: 'user-1',
      email: 'user@example.test',
      isActive: true,
      emailVerified: true,
      tokenVersion: 0,
      passwordHash: await argon2.hash('correct-password'),
      role: { name: 'member', scopes: [] },
      member: null,
    };
    findUnique.mockResolvedValue(user);
    createSession.mockResolvedValue(undefined);
    await expect(
      auth.login({ email: user.email, password: 'wrong-password' }),
    ).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
    updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      auth.login({ email: user.email, password: 'correct-password' }),
    ).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
    await auth.login({ email: user.email, password: 'correct-password' });
    verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: 'google-sub',
        email: user.email,
        email_verified: true,
      }),
    });
    await auth.googleLogin('google-token');
    deleteSession.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(auth.logout(user.id, 'session', 'hash')).rejects.toThrow();
    await auth.logout(user.id, 'session', 'hash');
    expect(record.mock.calls).toEqual([
      ['login', user.id],
      ['login', user.id],
      ['logout', user.id],
    ]);
  });

  it('records successful password changes and resets, not signup or failed updates', async () => {
    findUnique.mockResolvedValue({
      passwordHash: await argon2.hash('old-password'),
    });
    updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValue({ count: 1 });
    await expect(
      flows.changePassword('user-1', {
        currentPassword: 'old-password',
        newPassword: 'new-password',
      }),
    ).rejects.toThrow();
    await flows.changePassword('user-1', {
      currentPassword: 'old-password',
      newPassword: 'new-password',
    });
    consumeContinuation.mockResolvedValue({ userId: 'user-1', version: 0 });
    await flows.completePassword(
      { token: 'token', password: 'new-password' },
      AUTH_PURPOSE.VERIFY_EMAIL,
    );
    await flows.completePassword(
      { token: 'token', password: 'new-password' },
      AUTH_PURPOSE.PASSWORD_RESET,
    );
    expect(record.mock.calls).toEqual([
      ['password_change', 'user-1'],
      ['password_reset', 'user-1'],
    ]);
  });
});
