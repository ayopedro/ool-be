import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { MessagingService } from '../src/messaging/messaging.service';
import { NewsletterController } from '../src/newsletter/newsletter.controller';
import { NewsletterContentService } from '../src/newsletter/newsletter-content.service';
import { NewsletterCampaignService } from '../src/newsletter/newsletter-campaign.service';
import {
  NewsletterTokenDto,
  SubscribeDto,
} from '../src/newsletter/newsletter.dto';

Reflect.defineMetadata(
  'design:paramtypes',
  [SubscribeDto],
  NewsletterController.prototype,
  'subscribe',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [NewsletterTokenDto],
  NewsletterController.prototype,
  'confirm',
);

const databaseUrl = process.env.NEWSLETTER_TEST_DATABASE_URL;
const redisUrl = process.env.NEWSLETTER_TEST_REDIS_URL;

describe.skipIf(!databaseUrl || !redisUrl)(
  'newsletter confirmation queue',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let campaigns: NewsletterCampaignService;
    const campaignId = randomUUID();
    const email = `queue-${randomUUID()}@example.test`;
    const messaging = {
      send: vi.fn().mockResolvedValue(undefined),
      prepare: vi.fn(async () => messaging.send),
    };

    beforeAll(async () => {
      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('REDIS_URL', redisUrl);
      vi.stubEnv('JWT_ACCESS_SECRET', 'test-access');
      vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh');
      vi.stubEnv('AUTH_CODE_SECRET', 'test-code');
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
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .overrideProvider(MessagingService)
        .useValue(messaging)
        .overrideProvider(NewsletterContentService)
        .useValue({
          load: vi.fn().mockResolvedValue({
            subject: 'News',
            text: 'Hello',
            html: '<p>Hello</p>',
          }),
        })
        .overrideProvider(AuthEmailProcessor)
        .useValue({})
        .compile();
      app = module.createNestApplication();
      await app.init();
      campaigns = module.get(NewsletterCampaignService);
    });

    afterAll(async () => {
      if (app) await app.close();
      if (prisma) {
        await prisma.newsletterCampaign.deleteMany({
          where: { id: campaignId },
        });
        await prisma.newsletterSubscriber.deleteMany({ where: { email } });
        await prisma.$disconnect();
      }
      vi.unstubAllEnvs();
    });

    it('processes the queued request and confirms the emailed token', async () => {
      await request(app.getHttpServer())
        .post('/newsletter/subscribe')
        .send({ email })
        .expect(202);
      await vi.waitFor(() => expect(messaging.send).toHaveBeenCalledOnce(), {
        timeout: 5000,
      });
      const message = messaging.send.mock.calls[0][0];
      expect(message.to).toBe(email);
      const url = /https:\/\/\S+/.exec(message.text)![0];
      await request(app.getHttpServer())
        .post('/newsletter/confirm')
        .send({ token: new URL(url).searchParams.get('token') })
        .expect(200);
      expect(
        (
          await prisma.newsletterSubscriber.findUniqueOrThrow({
            where: { email },
          })
        ).confirmedAt,
      ).not.toBeNull();
      await campaigns.create({
        documentId: 'news-1',
        revision: 'rev-1',
        requestId: campaignId,
      });
      await vi.waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(2), {
        timeout: 10000,
      });
      await vi.waitFor(
        async () =>
          expect((await campaigns.status(campaignId)).counts.accepted).toBe(1),
        { timeout: 5000 },
      );
    }, 15000);
  },
);
