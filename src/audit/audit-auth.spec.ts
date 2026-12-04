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
  const create = vi.fn();
  const updateMany = vi.fn();
  const createSession = vi.fn();
  const deleteSession = vi.fn();
  const consumeContinuation = vi.fn();
  const verifyIdToken = vi.fn();
  const queueCode = vi.fn();
  let appEnvironment: string;
  let auth: AuthService;
  let flows: AuthFlowService;

  beforeEach(async () => {
    vi.clearAllMocks();
    findUnique.mockReset();
    appEnvironment = 'local';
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
          useValue: { user: { findUnique, create, updateMany } },
        },
        {
          provide: JwtService,
          useValue: { signAsync: vi.fn().mockResolvedValue('token') },
        },
        {
          provide: ConfigService,
          useValue: {
            get: vi.fn((key: string) =>
              key === 'app.environment' ? appEnvironment : 'secret',
            ),
          },
        },
        { provide: OAuth2Client, useValue: { verifyIdToken } },
        {
          provide: AuthTokenStore,
          useValue: { createSession, deleteSession, consumeContinuation },
        },
        { provide: MessageQueueService, useValue: { queueCode } },
        { provide: AuditService, useValue: { record } },
        { provide: Logger, useValue: {} },
      ],
    }).compile();
    auth = module.get(AuthService);
    flows = module.get(AuthFlowService);
    await auth.onModuleInit();
  });

  it('rejects disposable signup and pending signup completion in production', async () => {
    appEnvironment = 'production';
    await expect(
      flows.signup({
        email: 'person@sub.mailinator.com',
        firstName: 'Test',
        lastName: 'User',
      }),
    ).rejects.toThrow('Disposable email addresses are not allowed');
    expect(findUnique).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    consumeContinuation.mockResolvedValue({ userId: 'user-1', version: 0 });
    findUnique.mockResolvedValue({ email: 'person@mailinator.com' });
    await expect(
      flows.completePassword(
        { token: 'token', password: 'new-password' },
        AUTH_PURPOSE.VERIFY_EMAIL,
      ),
    ).rejects.toThrow('Invalid or expired token');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each(['local', 'staging'])(
    'allows disposable addresses in %s',
    async (environment) => {
      appEnvironment = environment;
      findUnique.mockResolvedValue({ isActive: true });
      await flows.signup({
        email: 'person@mailinator.com',
        firstName: 'Test',
        lastName: 'User',
      });
      expect(queueCode).toHaveBeenCalledOnce();
      findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'person@mailinator.com',
        isActive: true,
        emailVerified: true,
        tokenVersion: 0,
        passwordHash: await argon2.hash('correct-password'),
        roles: [{ name: 'member', scopes: [] }],
        member: null,
      });
      await auth.login({
        email: 'person@mailinator.com',
        password: 'correct-password',
      });
      verifyIdToken.mockResolvedValue({
        getPayload: () => ({
          sub: 'google-sub',
          email: 'person@mailinator.com',
          email_verified: true,
        }),
      });
      await auth.googleLogin('google-token');
      expect(createSession).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects password and Google sign-in for disposable accounts in production', async () => {
    appEnvironment = 'production';
    const user = {
      id: 'user-1',
      email: 'person@mailinator.com',
      isActive: true,
      emailVerified: true,
      tokenVersion: 0,
      passwordHash: await argon2.hash('correct-password'),
      roles: [{ name: 'member', scopes: [] }],
      member: null,
    };
    findUnique.mockResolvedValue(user);
    await expect(
      auth.login({ email: user.email, password: 'correct-password' }),
    ).rejects.toThrow('Invalid email or password');
    verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: 'google-sub',
        email: 'person@sub.mailinator.com',
        email_verified: true,
      }),
    });
    await expect(auth.googleLogin('google-token')).rejects.toThrow(
      'Unable to sign in with Google',
    );
    verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: 'google-sub',
        email: 'person@gmail.com',
        email_verified: true,
      }),
    });
    await expect(auth.googleLogin('google-token')).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
  });

  it('rejects overlong names when creating a Google account', async () => {
    findUnique.mockResolvedValue(null);
    verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: 'google-sub',
        email: 'person@gmail.com',
        email_verified: true,
        given_name: 'a'.repeat(31),
        family_name: 'Valid',
      }),
    });
    await expect(auth.googleLogin('google-token')).rejects.toThrow(
      'Google account names must be at most 30 characters',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('records sign-ins, logouts and why a known account failed to sign in', async () => {
    appEnvironment = 'production';
    const user = {
      id: 'user-1',
      email: 'user@example.test',
      isActive: true,
      emailVerified: true,
      tokenVersion: 0,
      passwordHash: await argon2.hash('correct-password'),
      roles: [{ name: 'member', scopes: [] }],
      member: null,
    };
    findUnique.mockResolvedValue(user);
    createSession.mockResolvedValue(undefined);
    await expect(
      auth.login({ email: user.email, password: 'wrong-password' }),
    ).rejects.toThrow();
    expect(record.mock.calls).toEqual([
      [
        'login_failed',
        user.id,
        { label: 'Wrong password', privateGroup: false },
      ],
    ]);
    record.mockClear();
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

  it('records password changes, resets and finished sign-ups, not failed updates', async () => {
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
      ['signup_complete', 'user-1'],
      ['password_reset', 'user-1'],
    ]);
  });
});
