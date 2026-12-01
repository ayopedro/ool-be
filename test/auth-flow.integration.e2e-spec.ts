import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { decode } from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import Redis from 'ioredis';
import type { Job } from 'bullmq';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { AuthFlowService } from '../src/auth/auth-flow.service';
import {
  ChangePasswordDto,
  CompletePasswordDto,
  EmailDto,
  GoogleLoginDto,
  SignupDto,
  VerifyCodeDto,
} from '../src/auth/auth.dto';
import {
  AUTH_PURPOSE,
  PASSWORD_HASH_OPTIONS,
} from '../src/auth/auth.constants';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { AppUtilities } from '../src/common/app.utilities';
import { LoginDto } from '../src/auth/login.dto';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { MessageQueueService } from '../src/messaging/message-queue.service';
import { MessagingService } from '../src/messaging/messaging.service';
import { NewsletterEmailSettingsService } from '../src/messaging/newsletter-email-settings.service';
import { AuthEmailSettingsService } from '../src/messaging/auth-email-settings.service';
import { AuditService } from '../src/audit/audit.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
const accessSecret = 'test-access-secret';
const refreshSecret = 'test-refresh-secret';
const password = 'Integration-Password-123!';

@Controller('session-test')
class SessionTestController {
  @Get()
  get() {
    return 'ok';
  }
}

Reflect.defineMetadata(
  'design:paramtypes',
  [AuthService, AuthFlowService],
  AuthController,
);
Reflect.defineMetadata(
  'design:paramtypes',
  [LoginDto],
  AuthController.prototype,
  'login',
);
for (const [method, types] of Object.entries({
  signup: [SignupDto],
  completeSignup: [CompletePasswordDto],
  requestVerification: [EmailDto],
  confirmVerification: [VerifyCodeDto],
  forgotPassword: [EmailDto],
  verifyPasswordCode: [VerifyCodeDto],
  resetPassword: [CompletePasswordDto],
  changePassword: [Object, ChangePasswordDto],
  google: [GoogleLoginDto],
})) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    AuthController.prototype,
    method,
  );
}

describe.skipIf(!databaseUrl || !redisUrl)(
  'authentication flow with PostgreSQL and Redis',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let email: string;
    let roleName: string;
    let scopeName: string;
    let newEmail: string;
    let queued: string[];
    let processor: AuthEmailProcessor;
    let send: ReturnType<typeof vi.fn>;
    let verifyGoogle: ReturnType<typeof vi.fn>;
    let redis: Redis;
    let tokens: AuthTokenStore;
    let userId: string;

    async function deliverLatestCode(): Promise<string> {
      const challengeId = queued.at(-1);
      if (!challengeId) throw new Error('No queued challenge');
      await processor.process({ data: { challengeId } } as Job<{
        challengeId: string;
      }>);
      return JSON.parse(send.mock.calls.at(-1)![1].body).text.match(
        /\b\d{6}\b/,
      )[0];
    }

    beforeEach(async () => {
      const suffix = randomUUID();
      email = `auth-${suffix}@example.test`;
      newEmail = `new-${email}`;
      roleName = `auth-role-${suffix}`;
      scopeName = `auth-scope-${suffix}`;
      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('REDIS_URL', redisUrl);
      vi.stubEnv('JWT_ACCESS_SECRET', accessSecret);
      vi.stubEnv('JWT_REFRESH_SECRET', refreshSecret);
      vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
      queued = [];
      send = vi.fn().mockResolvedValue({ ok: true });
      verifyGoogle = vi.fn();
      vi.stubGlobal('fetch', send);
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      const config = new ConfigService<AppConfig, true>(configuration());
      redis = new Redis(redisUrl!);
      const role = await prisma.role.create({
        data: { name: roleName, scopes: { create: { name: scopeName } } },
      });
      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: await argon2.hash(password, PASSWORD_HASH_OPTIONS),
          roles: { connect: { id: role.id } },
          emailVerified: true,
        },
      });
      userId = user.id;
      const module = await Test.createTestingModule({
        imports: [AppModule],
        controllers: [SessionTestController],
      })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .overrideProvider(AuthEmailProcessor)
        .useValue({})
        .overrideProvider(MessageQueueService)
        .useValue({
          queueCode: async (id: string) => {
            queued.push(id);
          },
        })
        .overrideProvider(OAuth2Client)
        .useValue({ verifyIdToken: verifyGoogle })
        .compile();
      app = module.createNestApplication();
      await app.init();
      tokens = app.get(AuthTokenStore);
      processor = new AuthEmailProcessor(
        prisma,
        config,
        new MessagingService(
          config,
          new AuthEmailSettingsService(prisma, config),
          new NewsletterEmailSettingsService(prisma, config),
        ),
        tokens,
      );
    });

    afterEach(async () => {
      if (prisma) {
        const newUser = await prisma.user.findUnique({
          where: { email: newEmail },
          select: { id: true },
        });
        await prisma.auditEvent.deleteMany({
          where: { userId: { in: [userId, ...(newUser ? [newUser.id] : [])] } },
        });
        await prisma.user.deleteMany({ where: { email } });
        await prisma.user.deleteMany({ where: { email: newEmail } });
        await prisma.role.deleteMany({ where: { name: roleName } });
        await prisma.scope.deleteMany({ where: { name: scopeName } });
        await prisma.$disconnect();
      }
      if (app) await app.close();
      if (redis) await redis.quit();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it('persists successful authentication audit events without sensitive data', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'wrong-password' })
        .expect(401);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${login.body.data.refreshToken}`)
        .expect(200);
      const secondLogin = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/password/change')
        .set('Authorization', `Bearer ${secondLogin.body.data.accessToken}`)
        .send({ currentPassword: password, newPassword: 'A-new-password-123!' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const code = await deliverLatestCode();
      const verified = await request(app.getHttpServer())
        .post('/auth/password/verify')
        .send({ email, code })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/password/reset')
        .send({
          token: verified.body.data.token,
          password: 'Another-password-123!',
        })
        .expect(200);

      const records = await prisma.auditEvent.findMany({ where: { userId } });
      expect(records.map((record) => record.action).sort()).toEqual([
        'login',
        'login',
        'logout',
        'password_change',
        'password_reset',
      ]);
      for (const record of records) {
        expect(Object.keys(record).sort()).toEqual([
          'action',
          'createdAt',
          'id',
          'userId',
        ]);
        expect(record.createdAt).toBeInstanceOf(Date);
      }
      const page = await app.get(AuditService).list(100, 0);
      expect(page.filter((record) => record.userId === userId)).toHaveLength(5);
    });

    it('completes signup with one-time verification and returns the member profile', async () => {
      const details = {
        email: newEmail,
        firstName: 'Ada',
        lastName: 'Lovelace',
      };
      const responses = await Promise.all([
        request(app.getHttpServer()).post('/auth/signup').send(details),
        request(app.getHttpServer()).post('/auth/signup').send(details),
      ]);
      expect(responses.map((response) => response.status)).toEqual([202, 202]);
      const pending = await prisma.user.findUniqueOrThrow({
        where: { email: newEmail },
      });
      expect(
        await tokens.currentChallengeId(pending.id, AUTH_PURPOSE.VERIFY_EMAIL),
      ).not.toBeNull();
      for (const id of queued) {
        await processor.process({ data: { challengeId: id } } as Job<{
          challengeId: string;
        }>);
      }
      expect(send).toHaveBeenCalledTimes(1);
      const code = JSON.parse(send.mock.calls[0][1].body).text.match(
        /\b\d{6}\b/,
      )[0];
      const confirmation = await request(app.getHttpServer())
        .post('/auth/email-verification/confirm')
        .send({ email: newEmail, code })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/email-verification/confirm')
        .send({ email: newEmail, code })
        .expect(401);
      const complete = { token: confirmation.body.data.token, password };
      const completed = await Promise.all([
        request(app.getHttpServer())
          .post('/auth/signup/complete')
          .send(complete),
        request(app.getHttpServer())
          .post('/auth/signup/complete')
          .send(complete),
      ]);
      expect(completed.map((response) => response.status).sort()).toEqual([
        200, 401,
      ]);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: newEmail, password })
        .expect(200);
      expect(login.body.data.user.profile).toEqual({
        firstName: 'Ada',
        lastName: 'Lovelace',
      });
      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${login.body.data.accessToken}`)
        .expect(200);
      expect(me.body.data).toEqual(login.body.data.user);
    });

    it('enforces verification for existing accounts without changing their active status', async () => {
      await prisma.user.update({
        where: { email },
        data: { emailVerified: false },
      });
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/email-verification/request')
        .send({ email })
        .expect(202);
      const code = await deliverLatestCode();
      const result = await request(app.getHttpServer())
        .post('/auth/email-verification/confirm')
        .send({ email, code })
        .expect(200);
      expect(result.body.data).toBeNull();
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
    });

    it('resets passwords once and revokes existing access and refresh tokens', async () => {
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const code = await deliverLatestCode();
      const verified = await request(app.getHttpServer())
        .post('/auth/password/verify')
        .send({ email, code })
        .expect(200);
      const reset = {
        token: verified.body.data.token,
        password: 'A-new-password-123!',
      };
      const results = await Promise.all([
        request(app.getHttpServer()).post('/auth/password/reset').send(reset),
        request(app.getHttpServer()).post('/auth/password/reset').send(reset),
      ]);
      expect(results.map((response) => response.status).sort()).toEqual([
        200, 401,
      ]);
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${login.body.data.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${login.body.data.refreshToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: reset.password })
        .expect(200);
    });

    it('changes passwords and invalidates existing sessions', async () => {
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const code = await deliverLatestCode();
      const verified = await request(app.getHttpServer())
        .post('/auth/password/verify')
        .send({ email, code })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/password/change')
        .set('Authorization', `Bearer ${login.body.data.accessToken}`)
        .send({ currentPassword: password, newPassword: 'A-new-password-123!' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/password/reset')
        .send({
          token: verified.body.data.token,
          password: 'A-different-password-123!',
        })
        .expect(401);
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${login.body.data.accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${login.body.data.refreshToken}`)
        .expect(401);
    });

    it('locks a verification code after five incorrect attempts', async () => {
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const code = await deliverLatestCode();
      const wrongCode = code === '000000' ? '000001' : '000000';
      const flows = app.get(AuthFlowService);
      for (let i = 0; i < 5; i++) {
        await expect(
          flows.verifyCode(
            { email, code: wrongCode },
            AUTH_PURPOSE.PASSWORD_RESET,
          ),
        ).rejects.toThrow();
      }
      await expect(
        flows.verifyCode({ email, code }, AUTH_PURPOSE.PASSWORD_RESET),
      ).rejects.toThrow();
    });

    it('starts the code lifetime when a delayed job generates it', async () => {
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const id = queued.at(-1)!;
      const challengeKey = `auth:challenge:${AUTH_PURPOSE.PASSWORD_RESET}:${userId}`;
      const idKey = `auth:challenge-id:${id}`;
      await redis.pexpire(challengeKey, 2_000);
      await redis.pexpire(idKey, 2_000);
      const code = await deliverLatestCode();
      expect(await redis.pttl(challengeKey)).toBeGreaterThan(590_000);
      expect(await redis.pttl(idKey)).toBeGreaterThan(590_000);
      await request(app.getHttpServer())
        .post('/auth/password/verify')
        .send({ email, code })
        .expect(200);
    });

    it('does not deliver an older queued challenge after a resend', async () => {
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const oldId = queued.at(-1)!;
      await redis.del(`auth:cooldown:${AUTH_PURPOSE.PASSWORD_RESET}:${userId}`);
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const code = await deliverLatestCode();
      const calls = send.mock.calls.length;
      await processor.process({ data: { challengeId: oldId } } as Job<{
        challengeId: string;
      }>);
      expect(send).toHaveBeenCalledTimes(calls);
      await request(app.getHttpServer())
        .post('/auth/password/verify')
        .send({ email, code })
        .expect(200);
    });

    it('expires codes and invalidates previous codes when resending', async () => {
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const oldCode = await deliverLatestCode();
      await redis.del(`auth:cooldown:${AUTH_PURPOSE.PASSWORD_RESET}:${userId}`);
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      const newCode = await deliverLatestCode();
      if (newCode !== oldCode) {
        await request(app.getHttpServer())
          .post('/auth/password/verify')
          .send({ email, code: oldCode })
          .expect(401);
      }
      const challengeKey = `auth:challenge:${AUTH_PURPOSE.PASSWORD_RESET}:${userId}`;
      expect(await redis.pttl(challengeKey)).toBeGreaterThan(0);
      await redis.pexpire(challengeKey, 1);
      await new Promise((resolve) => setTimeout(resolve, 20));
      await request(app.getHttpServer())
        .post('/auth/password/verify')
        .send({ email, code: newCode })
        .expect(401);
    });

    it('does not link a Google identity to an existing email account', async () => {
      verifyGoogle.mockResolvedValue({
        getPayload: () => ({
          sub: 'google-subject',
          email,
          email_verified: true,
        }),
      });
      await request(app.getHttpServer())
        .post('/auth/google')
        .send({ idToken: 'token' })
        .expect(401);
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { email } }))
          .googleSubject,
      ).toBeNull();
      verifyGoogle.mockResolvedValue({
        getPayload: () => ({
          sub: 'google-subject',
          email: newEmail,
          email_verified: true,
        }),
      });
      const result = await request(app.getHttpServer())
        .post('/auth/google')
        .send({ idToken: 'token' })
        .expect(200);
      expect(result.body.data.user.email).toBe(newEmail);
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { email: newEmail } }))
          .lastLogin,
      ).toBeInstanceOf(Date);
      await prisma.user.update({
        where: { email: newEmail },
        data: { isSuspended: true },
      });
      await request(app.getHttpServer())
        .post('/auth/google')
        .send({ idToken: 'token' })
        .expect(401);
      await prisma.user.update({
        where: { email: newEmail },
        data: { isActive: false, isSuspended: false },
      });
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send({ email: newEmail, firstName: 'Ada', lastName: 'Lovelace' })
        .expect(202);
      await processor.process({ data: { challengeId: queued.at(-1)! } } as Job<{
        challengeId: string;
      }>);
      expect(send).not.toHaveBeenCalled();
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { email: newEmail } }))
          .isActive,
      ).toBe(false);
    });

    it('returns the same super-admin counselling capabilities from password, Google and me', async () => {
      const previousAdmin = await prisma.role.findUnique({
        where: { name: 'admin' },
      });
      const previousScope = await prisma.scope.findUnique({
        where: { name: 'counselling:read' },
      });
      const admin = await prisma.role.upsert({
        where: { name: 'admin' },
        create: { name: 'admin' },
        update: {},
      });
      const counselling = await prisma.scope.upsert({
        where: { name: 'counselling:read' },
        create: { name: 'counselling:read' },
        update: {},
      });
      const profile = await prisma.permissionProfile.create({
        data: { name: `counselling-${randomUUID()}` },
      });
      const originalRole = await prisma.role.findUniqueOrThrow({
        where: { name: roleName },
      });
      try {
        await prisma.user.update({
          where: { id: userId },
          data: {
            roles: { connect: { id: admin.id } },
            isSuperAdmin: true,
            googleSubject: `google-${userId}`,
            permissionProfileId: profile.id,
          },
        });
        verifyGoogle.mockResolvedValue({
          getPayload: () => ({
            sub: `google-${userId}`,
            email,
            email_verified: true,
          }),
        });
        for (const authorized of [false, true]) {
          await prisma.permissionProfile.update({
            where: { id: profile.id },
            data: {
              scopes: { set: authorized ? [{ id: counselling.id }] : [] },
            },
          });
          const login = await request(app.getHttpServer())
            .post('/auth/login')
            .send({ email, password })
            .expect(200);
          const google = await request(app.getHttpServer())
            .post('/auth/google')
            .send({ idToken: 'token' })
            .expect(200);
          const me = await request(app.getHttpServer())
            .get('/auth/me')
            .set('Authorization', `Bearer ${login.body.data.accessToken}`)
            .expect(200);
          expect(login.body.data.user).toEqual(google.body.data.user);
          expect(login.body.data.user).toEqual(me.body.data);
          expect(login.body.data.user.isSuperAdmin).toBe(true);
          expect(login.body.data.user.scopes).toContain('counselling:read');
        }
      } finally {
        await prisma.user.update({
          where: { id: userId },
          data: {
            roles: { connect: { id: originalRole.id } },
            isSuperAdmin: false,
            permissionProfileId: null,
            googleSubject: null,
          },
        });
        await prisma.permissionProfile.delete({ where: { id: profile.id } });
        if (!previousScope)
          await prisma.scope.delete({ where: { id: counselling.id } });
        if (!previousAdmin)
          await prisma.role.delete({ where: { id: admin.id } });
      }
    });

    it('rejects invalid and unverified Google credentials', async () => {
      verifyGoogle.mockRejectedValueOnce(new Error('Invalid token'));
      await request(app.getHttpServer())
        .post('/auth/google')
        .send({ idToken: 'invalid' })
        .expect(401);
      verifyGoogle.mockResolvedValueOnce({
        getPayload: () => ({
          sub: 'google-subject',
          email: newEmail,
          email_verified: false,
        }),
      });
      await request(app.getHttpServer())
        .post('/auth/google')
        .send({ idToken: 'unverified' })
        .expect(401);
      expect(
        await prisma.user.findUnique({ where: { email: newEmail } }),
      ).toBeNull();
    });

    it('surfaces queue failures and permits a retry', async () => {
      vi.spyOn(app.get(MessageQueueService), 'queueCode').mockRejectedValueOnce(
        new Error('queue unavailable'),
      );
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(500);
      expect(
        await tokens.currentChallengeId(userId, AUTH_PURPOSE.PASSWORD_RESET),
      ).toBeNull();
      await request(app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email })
        .expect(202);
      expect(
        await tokens.currentChallengeId(userId, AUTH_PURPOSE.PASSWORD_RESET),
      ).not.toBeNull();
    });

    it('issues, rotates and revokes refresh sessions', async () => {
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: email.toUpperCase(), password })
        .expect(200);
      const { accessToken, refreshToken } = login.body.data;
      expect(login.body.data.user).toEqual({
        id: expect.any(String),
        email,
        role: roleName,
        isSuperAdmin: false,
        scopes: [scopeName],
        profile: null,
      });
      expect(typeof accessToken).toBe('string');
      expect(typeof refreshToken).toBe('string');
      const accessClaims = decode(accessToken);
      const refreshClaims = decode(refreshToken);
      expect(accessClaims).toMatchObject({ type: 'access' });
      expect(refreshClaims).toMatchObject({ type: 'refresh' });
      if (!accessClaims || typeof accessClaims === 'string')
        throw new Error('Invalid access claims');
      if (!refreshClaims || typeof refreshClaims === 'string')
        throw new Error('Invalid refresh claims');
      expect(accessClaims.exp! - accessClaims.iat!).toBe(60 * 60);
      expect(refreshClaims.exp! - refreshClaims.iat!).toBe(7 * 24 * 60 * 60);
      const tokenHash = await redis.get(
        `auth:session:${userId}:${refreshClaims.sid}`,
      );
      expect(tokenHash).toBe(AppUtilities.hashRefreshToken(refreshToken));
      expect(tokenHash).not.toContain(refreshToken);

      await request(app.getHttpServer())
        .get('/session-test')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
      const refresh = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${refreshToken}`)
        .expect(200);
      expect(refresh.body.data.refreshToken).not.toBe(refreshToken);
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${refreshToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${refresh.body.data.refreshToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${refresh.body.data.refreshToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${refresh.body.data.refreshToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .get('/session-test')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
    });

    it('rejects unknown, inactive and invalid-password accounts without issuing sessions', async () => {
      const wrongPassword = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'wrong-password' })
        .expect(401);
      const unknownUser = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: `unknown-${randomUUID()}@example.test`, password })
        .expect(401);
      expect(unknownUser.body).toEqual(wrongPassword.body);
      await prisma.user.update({
        where: { email },
        data: { isActive: false },
      });
      const inactiveUser = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(401);
      expect(inactiveUser.body).toEqual(wrongPassword.body);
      expect(await redis.keys(`auth:session:${userId}:*`)).toHaveLength(0);
    });

    it('rejects a refresh token whose cached session has expired', async () => {
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      const claims = decode(login.body.data.refreshToken);
      if (!claims || typeof claims === 'string')
        throw new Error('Invalid refresh claims');
      await redis.del(`auth:session:${userId}:${claims.sid}`);
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${login.body.data.refreshToken}`)
        .expect(401);
    });

    it('permits only one concurrent refresh with the same token', async () => {
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      const bearer = `Bearer ${login.body.data.refreshToken}`;
      const responses = await Promise.all([
        request(app.getHttpServer())
          .post('/auth/refresh')
          .set('Authorization', bearer),
        request(app.getHttpServer())
          .post('/auth/refresh')
          .set('Authorization', bearer),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 401,
      ]);
    });

    it('rejects invalid credentials and throttles repeated login attempts', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'not-an-email', password })
        .expect(400);
      for (let i = 0; i < 4; i++) {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'wrong-password' })
          .expect(401);
      }
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(429);
    });
  },
);
