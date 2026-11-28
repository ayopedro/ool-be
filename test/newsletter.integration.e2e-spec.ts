import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import {
  AuthEmailProcessor,
  AUTH_EMAIL_QUEUE,
} from '../src/messaging/auth-email.processor';
import { MessagingService } from '../src/messaging/messaging.service';
import { NewsletterController } from '../src/newsletter/newsletter.controller';
import {
  NewsletterTokenDto,
  SendNewsletterDto,
  SubscribeDto,
} from '../src/newsletter/newsletter.dto';
import {
  NEWSLETTER_QUEUE,
  NewsletterProcessor,
} from '../src/newsletter/newsletter.processor';
import { NewsletterService } from '../src/newsletter/newsletter.service';
import { NewsletterContentService } from '../src/newsletter/newsletter-content.service';

for (const [method, types] of Object.entries({
  subscribe: [SubscribeDto],
  confirm: [NewsletterTokenDto],
  unsubscribe: [NewsletterTokenDto],
  send: [Object, SendNewsletterDto],
})) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    NewsletterController.prototype,
    method,
  );
}

const databaseUrl = process.env.NEWSLETTER_TEST_DATABASE_URL;
const secret = 'newsletter-test-access-secret';
const campaign = { documentId: 'newsletter-test', revision: 'revision-1' };

describe.skipIf(!databaseUrl)(
  'newsletter with dedicated PostgreSQL database',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let newsletter: NewsletterService;
    let adminToken: string;
    let memberToken: string;
    let unprivilegedToken: string;
    const userIds: string[] = [];
    const roleIds: string[] = [];
    let scopeId: string | undefined;
    let profileId: string | undefined;
    const queue = { add: vi.fn().mockResolvedValue(undefined) };
    const messaging = { send: vi.fn().mockResolvedValue(undefined) };
    const email = `newsletter-${randomUUID()}@example.test`;
    const bearer = (id: string) =>
      `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;

    beforeAll(async () => {
      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('JWT_ACCESS_SECRET', secret);
      vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
      vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client');
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('SENDGRID_API_KEY', 'test');
      vi.stubEnv('NEWSLETTER_FRONTEND_URL', 'https://frontend.example.test');
      vi.stubEnv(
        'NEWSLETTER_TOKEN_SECRET',
        'a-stable-test-secret-at-least-32-characters',
      );
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      if (await prisma.newsletterSubscriber.count()) {
        throw new Error(
          'Newsletter integration test requires an empty, dedicated database',
        );
      }
      const scope = await prisma.scope.create({
        data: { name: 'newsletter:send' },
      });
      scopeId = scope.id;
      const adminRole = await prisma.role.create({
        data: { name: 'admin', scopes: { connect: { id: scope.id } } },
      });
      const memberRole = await prisma.role.create({
        data: { name: 'member', scopes: { connect: { id: scope.id } } },
      });
      roleIds.push(adminRole.id, memberRole.id);
      const profile = await prisma.permissionProfile.create({
        data: { name: 'unprivileged' },
      });
      profileId = profile.id;
      const [admin, member, unprivileged] = await Promise.all([
        prisma.user.create({
          data: {
            email: 'admin@example.test',
            roleId: adminRole.id,
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: 'member@example.test',
            roleId: memberRole.id,
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: 'other@example.test',
            roleId: adminRole.id,
            permissionProfileId: profile.id,
            emailVerified: true,
          },
        }),
      ]);
      userIds.push(...[admin, member, unprivileged].map((user) => user.id));
      [adminToken, memberToken, unprivilegedToken] = [
        admin,
        member,
        unprivileged,
      ].map((user) => bearer(user.id));
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .overrideProvider(MessagingService)
        .useValue(messaging)
        .overrideProvider(NewsletterContentService)
        .useValue({
          load: vi.fn().mockResolvedValue({
            subject: 'News',
            text: 'Content',
            html: '<p>Content</p>',
          }),
        })
        .overrideProvider(getQueueToken(NEWSLETTER_QUEUE))
        .useValue(queue)
        .overrideProvider(getQueueToken(AUTH_EMAIL_QUEUE))
        .useValue(queue)
        .overrideProvider(AuthEmailProcessor)
        .useValue({})
        .overrideProvider(NewsletterProcessor)
        .useValue({})
        .compile();
      app = module.createNestApplication();
      await app.init();
      newsletter = module.get(NewsletterService);
    });

    afterAll(async () => {
      if (prisma) {
        await prisma.newsletterSubscriber.deleteMany({ where: { email } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        if (profileId) {
          await prisma.permissionProfile.deleteMany({
            where: { id: profileId },
          });
        }
        await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
        if (scopeId) await prisma.scope.deleteMany({ where: { id: scopeId } });
      }
      if (app) await app.close();
      if (prisma) await prisma.$disconnect();
      vi.unstubAllEnvs();
    });

    it('requires an admin and scope and validates public inputs', async () => {
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .send(campaign)
        .expect(401);
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', memberToken)
        .send(campaign)
        .expect(403);
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', unprivilegedToken)
        .send(campaign)
        .expect(403);
      await request(app.getHttpServer())
        .post('/newsletter/subscribe')
        .send({ email: 'invalid' })
        .expect(400);
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send({ documentId: 'drafts.news', revision: '1' })
        .expect(400);
    });

    it('requires confirmation, enforces unsubscribe, and reports provider failures', async () => {
      const accepted = await request(app.getHttpServer())
        .post('/newsletter/subscribe')
        .send({ email: email.toUpperCase() })
        .expect(202);
      expect(accepted.body).toEqual({ message: 'Success', data: null });
      expect(queue.add).toHaveBeenCalledWith(
        'confirm',
        { email },
        expect.any(Object),
      );
      expect(
        (
          await request(app.getHttpServer())
            .post('/newsletter/send')
            .set('Authorization', adminToken)
            .send(campaign)
            .expect(200)
        ).body.data,
      ).toEqual({ sent: 0, failed: 0 });

      await newsletter.sendConfirmation(email);
      const confirmUrl = /https:\/\/\S+/.exec(
        messaging.send.mock.calls.at(-1)![0].text,
      )![0];
      const confirmToken = new URL(confirmUrl).searchParams.get('token');
      expect(confirmToken).toBeTruthy();
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token: confirmToken })
        .expect(200);
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token: confirmToken })
        .expect(400);
      messaging.send.mockClear();
      await newsletter.sendConfirmation(email);
      expect(messaging.send).not.toHaveBeenCalled();

      const sent = await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send(campaign)
        .expect(200);
      expect(sent.body.data).toEqual({ sent: 1, failed: 0 });
      const message = messaging.send.mock.calls.at(-1)![0];
      expect(message.to).toBe(email);
      const unsubscribeUrl = /https:\/\/\S+/.exec(message.text)![0];
      const unsubscribeToken = new URL(unsubscribeUrl).searchParams.get(
        'token',
      );
      expect(unsubscribeToken).toBeTruthy();
      messaging.send.mockRejectedValueOnce(new Error('provider unavailable'));
      const failed = await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send(campaign)
        .expect(200);
      expect(failed.body.data).toEqual({ sent: 0, failed: 1 });
      expect(JSON.stringify(failed.body)).not.toContain(email);

      await request(app.getHttpServer())
        .post('/newsletter/unsubscribe')
        .send({ token: unsubscribeToken })
        .expect(200);
      const after = await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send(campaign)
        .expect(200);
      expect(after.body.data).toEqual({ sent: 0, failed: 0 });
      await newsletter.sendConfirmation(email);
      const secondUrl = /https:\/\/\S+/.exec(
        messaging.send.mock.calls.at(-1)![0].text,
      )![0];
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token: new URL(secondUrl).searchParams.get('token') })
        .expect(200);
      await request(app.getHttpServer())
        .post('/newsletter/unsubscribe')
        .send({ token: unsubscribeToken })
        .expect(400);
    });

    it('serializes an unsubscribe against an in-flight delivery', async () => {
      await newsletter.send(campaign);
      const message = messaging.send.mock.calls.at(-1)![0];
      const link = /https:\/\/\S+/.exec(message.text)![0];
      const token = new URL(link).searchParams.get('token')!;
      let release!: () => void;
      let started!: () => void;
      const sending = new Promise<void>((resolve) => {
        started = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      messaging.send.mockImplementationOnce(async () => {
        started();
        await gate;
      });
      const delivery = newsletter.send(campaign);
      await sending;
      const unsubscribe = newsletter.unsubscribe(token);
      release();
      expect(await delivery).toEqual({ sent: 1, failed: 0 });
      await unsubscribe;
      expect(await newsletter.send(campaign)).toEqual({
        sent: 0,
        failed: 0,
      });
    });

    it('stores a hash and rejects expired confirmation tokens', async () => {
      await newsletter.sendConfirmation(email);
      const message = messaging.send.mock.calls.at(-1)![0];
      const link = /https:\/\/\S+/.exec(message.text)![0];
      const token = new URL(link).searchParams.get('token')!;
      const subscriber = await prisma.newsletterSubscriber.findUniqueOrThrow({
        where: { email },
      });
      expect(subscriber.confirmationHash).not.toBe(token);
      await prisma.newsletterSubscriber.update({
        where: { email },
        data: { confirmationExpiresAt: new Date(0) },
      });
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token })
        .expect(400);
    });
  },
);
