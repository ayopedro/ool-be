import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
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
  RetryNewsletterDto,
  SendNewsletterDto,
  SubscribeDto,
} from '../src/newsletter/newsletter.dto';
import {
  NEWSLETTER_QUEUE,
  NewsletterProcessor,
} from '../src/newsletter/newsletter.processor';
import { NewsletterService } from '../src/newsletter/newsletter.service';
import { NewsletterContentService } from '../src/newsletter/newsletter-content.service';
import { NewsletterCampaignService } from '../src/newsletter/newsletter-campaign.service';

for (const [method, types] of Object.entries({
  subscribe: [SubscribeDto],
  confirm: [NewsletterTokenDto],
  unsubscribe: [NewsletterTokenDto],
  send: [SendNewsletterDto],
  campaign: [String],
  retry: [String, RetryNewsletterDto],
  cancel: [String],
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
const campaign = () => ({
  documentId: 'newsletter-test',
  revision: 'revision-1',
  requestId: randomUUID(),
});

describe.skipIf(!databaseUrl)(
  'newsletter with dedicated PostgreSQL database',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let newsletter: NewsletterService;
    let campaigns: NewsletterCampaignService;
    let content: NewsletterContentService;
    let messageService: MessagingService;
    let adminToken: string;
    let memberToken: string;
    let unprivilegedToken: string;
    let latestUnsubscribeToken: string;
    const userIds: string[] = [];
    const roleIds: string[] = [];
    let scopeId: string | undefined;
    let profileId: string | undefined;
    const campaignIds: string[] = [];
    const queue = { add: vi.fn().mockResolvedValue(undefined) };
    const messaging = {
      send: vi.fn().mockResolvedValue(undefined),
      prepare: vi.fn(async () => messaging.send),
    };
    const email = `newsletter-${randomUUID()}@example.test`;
    const bearer = (id: string) =>
      `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
    const createCampaign = async () => {
      const body = campaign();
      campaignIds.push(body.requestId);
      const response = await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send(body)
        .expect(202);
      expect(response.body.data).toEqual({ campaignId: body.requestId });
      return body;
    };
    const status = (id: string) =>
      request(app.getHttpServer())
        .get(`/newsletter/campaigns/${id}`)
        .set('Authorization', adminToken)
        .expect(200);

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
      vi.stubEnv('FRONTEND_URL', 'https://frontend.example.test');
      vi.stubEnv(
        'NEWSLETTER_TOKEN_SECRET',
        'a-stable-test-secret-at-least-32-characters',
      );
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      if (await prisma.newsletterSubscriber.count())
        throw new Error(
          'Newsletter integration test requires an empty, dedicated database',
        );
      const scope = await prisma.scope.create({
        data: { name: 'newsletter:send' },
      });
      scopeId = scope.id;
      const adminRole = await prisma.role.create({
        data: { name: 'admin', scopes: { connect: { id: scope.id } } },
      });
      roleIds.push(adminRole.id);
      const memberRole = await prisma.role.create({
        data: { name: 'member', scopes: { connect: { id: scope.id } } },
      });
      roleIds.push(memberRole.id);
      const profile = await prisma.permissionProfile.create({
        data: { name: 'unprivileged' },
      });
      profileId = profile.id;
      const [admin, member, unprivileged] = await Promise.all([
        prisma.user.create({
          data: {
            email: 'admin@example.test',
            roles: { connect: { id: adminRole.id } },
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: 'member@example.test',
            roles: { connect: { id: memberRole.id } },
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: 'other@example.test',
            roles: { connect: { id: adminRole.id } },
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
      const registry = module.get(SchedulerRegistry);
      for (const name of registry.getIntervals()) registry.deleteInterval(name);
      newsletter = module.get(NewsletterService);
      campaigns = module.get(NewsletterCampaignService);
      content = module.get(NewsletterContentService);
      messageService = module.get(MessagingService);
    });

    afterAll(async () => {
      if (prisma) {
        await prisma.newsletterCampaign.deleteMany({
          where: { id: { in: campaignIds } },
        });
        await prisma.newsletterSubscriber.deleteMany({ where: { email } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        if (profileId)
          await prisma.permissionProfile.deleteMany({
            where: { id: profileId },
          });
        await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
        if (scopeId) await prisma.scope.deleteMany({ where: { id: scopeId } });
      }
      if (app) await app.close();
      if (prisma) await prisma.$disconnect();
      vi.unstubAllEnvs();
    });

    it('enforces admin and scope and validates public inputs', async () => {
      const body = campaign();
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .send(body)
        .expect(401);
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', memberToken)
        .send(body)
        .expect(403);
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', unprivilegedToken)
        .send(body)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/newsletter/campaigns/${body.requestId}`)
        .set('Authorization', memberToken)
        .expect(403);
      await request(app.getHttpServer())
        .post('/newsletter/subscribe')
        .send({ email: 'invalid' })
        .expect(400);
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send({ ...body, documentId: 'drafts.news' })
        .expect(400);
    });

    it('confirms consent and creates idempotent durable campaigns', async () => {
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
      const empty = await createCampaign();
      expect((await status(empty.requestId)).body.data.counts.pending).toBe(0);
      await newsletter.sendConfirmation(email);
      const confirmUrl = /https:\/\/\S+/.exec(
        messaging.send.mock.calls.at(-1)![0].text,
      )![0];
      const token = new URL(confirmUrl).searchParams.get('token');
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token })
        .expect(200);
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token })
        .expect(400);
      messaging.send.mockClear();
      const body = await createCampaign();
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send(body)
        .expect(202);
      await request(app.getHttpServer())
        .post('/newsletter/send')
        .set('Authorization', adminToken)
        .send({ ...body, documentId: 'another' })
        .expect(409);
      const before = (await status(body.requestId)).body.data;
      expect(before.status).toBe('processing');
      expect(before.counts.pending).toBe(1);
      expect(JSON.stringify(before)).not.toContain(email);
      await campaigns.processPending();
      const after = (await status(body.requestId)).body.data;
      expect(after.status).toBe('completed');
      expect(after.counts.accepted).toBe(1);
      expect(messaging.send).toHaveBeenCalledOnce();
      expect(messaging.send.mock.calls[0][0].html).toContain('Unsubscribe');
      await campaigns.processPending();
      expect(messaging.send).toHaveBeenCalledOnce();
    });

    it('does not automatically retry uncertain outcomes and makes acknowledged retries idempotent', async () => {
      const body = await createCampaign();
      messaging.send.mockClear();
      messaging.send.mockRejectedValueOnce(new Error('provider timeout'));
      await campaigns.processPending();
      expect((await status(body.requestId)).body.data).toMatchObject({
        status: 'completed_with_unknown',
        counts: { unknown: 1 },
      });
      await campaigns.processPending();
      expect(messaging.send).toHaveBeenCalledOnce();
      const retry = {
        requestId: randomUUID(),
        acknowledgePossibleDuplicates: true,
      };
      const url = `/newsletter/campaigns/${body.requestId}/retry`;
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', adminToken)
        .send({ ...retry, acknowledgePossibleDuplicates: false })
        .expect(400);
      expect(
        (
          await request(app.getHttpServer())
            .post(url)
            .set('Authorization', adminToken)
            .send(retry)
            .expect(202)
        ).body.data,
      ).toEqual({ retried: 1 });
      expect(
        (
          await request(app.getHttpServer())
            .post(url)
            .set('Authorization', adminToken)
            .send(retry)
            .expect(202)
        ).body.data,
      ).toEqual({ retried: 1 });
      await campaigns.processPending();
      expect((await status(body.requestId)).body.data.counts.accepted).toBe(1);
      expect(messaging.send).toHaveBeenCalledTimes(2);
      latestUnsubscribeToken = new URL(
        /https:\/\/\S+/.exec(messaging.send.mock.calls.at(-1)![0].text)![0],
      ).searchParams.get('token')!;
      await prisma.newsletterDelivery.updateMany({
        where: { campaignId: body.requestId },
        data: { status: 'UNKNOWN' },
      });
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', adminToken)
        .send(retry)
        .expect(202);
      await campaigns.processPending();
      expect((await status(body.requestId)).body.data.counts.unknown).toBe(1);
      expect(messaging.send).toHaveBeenCalledTimes(2);
    });

    it('deduplicates concurrent campaign requests and competing workers', async () => {
      const body = campaign();
      campaignIds.push(body.requestId);
      await Promise.all(
        [1, 2].map(() =>
          request(app.getHttpServer())
            .post('/newsletter/send')
            .set('Authorization', adminToken)
            .send(body)
            .expect(202),
        ),
      );
      expect((await status(body.requestId)).body.data.counts.pending).toBe(1);
      messaging.send.mockClear();
      const secondWorker = new NewsletterCampaignService(
        prisma,
        messageService,
        newsletter,
        content,
      );
      await Promise.all([
        campaigns.processPending(),
        secondWorker.processPending(),
      ]);
      expect((await status(body.requestId)).body.data.counts.accepted).toBe(1);
      expect(messaging.send).toHaveBeenCalledOnce();
    });

    it('requires newsletter send permission to cancel and makes cancellation irreversible', async () => {
      const body = await createCampaign();
      const url = `/newsletter/campaigns/${body.requestId}/cancel`;
      await request(app.getHttpServer()).post(url).expect(401);
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', memberToken)
        .expect(403);
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', unprivilegedToken)
        .expect(403);
      const response = await request(app.getHttpServer())
        .post(url)
        .set('Authorization', adminToken)
        .expect(200);
      expect(response.body.data).toEqual({ cancelled: true });
      expect((await status(body.requestId)).body.data).toMatchObject({
        status: 'cancelled',
        counts: { skipped: 1 },
      });
      await request(app.getHttpServer())
        .post(`/newsletter/campaigns/${body.requestId}/retry`)
        .set('Authorization', adminToken)
        .send({ requestId: randomUUID(), acknowledgePossibleDuplicates: true })
        .expect(409);
    });

    it('recovers interrupted attempts as unknown without automatic redelivery', async () => {
      const body = await createCampaign();
      await prisma.newsletterDelivery.updateMany({
        where: { campaignId: body.requestId },
        data: {
          status: 'SENDING',
          attemptId: randomUUID(),
          updatedAt: new Date(0),
        },
      });
      messaging.send.mockClear();
      await campaigns.processPending();
      expect((await status(body.requestId)).body.data).toMatchObject({
        status: 'completed_with_unknown',
        counts: { unknown: 1 },
      });
      expect(messaging.send).not.toHaveBeenCalled();
    });

    it('skips unsubscribed and re-subscribed recipients from old campaign snapshots', async () => {
      const body = await createCampaign();
      const token = latestUnsubscribeToken;
      await request(app.getHttpServer())
        .post('/newsletter/unsubscribe')
        .send({ token })
        .expect(200);
      await newsletter.sendConfirmation(email);
      const confirmation = new URL(
        /https:\/\/\S+/.exec(messaging.send.mock.calls.at(-1)![0].text)![0],
      ).searchParams.get('token');
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token: confirmation })
        .expect(200);
      messaging.send.mockClear();
      await campaigns.processPending();
      expect((await status(body.requestId)).body.data.counts.skipped).toBe(1);
      expect(messaging.send).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .post('/newsletter/unsubscribe')
        .send({ token })
        .expect(400);
    });

    it('serializes unsubscribe against an in-flight delivery', async () => {
      const initial = await createCampaign();
      await campaigns.processPending();
      const token = new URL(
        /https:\/\/\S+/.exec(messaging.send.mock.calls.at(-1)![0].text)![0],
      ).searchParams.get('token')!;
      expect((await status(initial.requestId)).body.data.counts.accepted).toBe(
        1,
      );
      await createCampaign();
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
      const delivery = campaigns.processPending();
      await sending;
      const unsubscribe = newsletter.unsubscribe(token);
      release();
      await delivery;
      await unsubscribe;
      const after = await createCampaign();
      expect((await status(after.requestId)).body.data.counts.pending).toBe(0);
    });

    it('stores a hash and rejects expired confirmation tokens', async () => {
      await newsletter.sendConfirmation(email);
      const token = new URL(
        /https:\/\/\S+/.exec(messaging.send.mock.calls.at(-1)![0].text)![0],
      ).searchParams.get('token')!;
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
