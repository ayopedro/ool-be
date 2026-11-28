import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailSettingsService } from '../src/messaging/auth-email-settings.service';
import { MessageProvider } from '../src/messaging/message-provider.enum';
import { MessagingService } from '../src/messaging/messaging.service';
import { NewsletterEmailSettingsService } from '../src/messaging/newsletter-email-settings.service';
import { lockNewsletterSettings } from '../src/messaging/newsletter-settings-lock';
import { NewsletterCampaignService } from '../src/newsletter/newsletter-campaign.service';
import type { NewsletterContentService } from '../src/newsletter/newsletter-content.service';
import type { NewsletterService } from '../src/newsletter/newsletter.service';

const databaseUrl = process.env.NEWSLETTER_SETTINGS_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)(
  'newsletter settings with dedicated PostgreSQL',
  () => {
    let prisma: PrismaService;
    let settings: NewsletterEmailSettingsService;
    let campaigns: NewsletterCampaignService;
    let messaging: MessagingService;
    const config = new ConfigService({
      database: { url: databaseUrl },
      messaging: {
        provider: MessageProvider.SendGrid,
        from: 'env@example.test',
        apiKey: 'env-secret',
        resendApiKey: 'auth-secret',
        encryptionKey: Buffer.alloc(32, 1).toString('base64'),
      },
    }) as ConfigService<AppConfig, true>;

    async function campaign(
      statuses: ('PENDING' | 'SENDING' | 'ACCEPTED' | 'UNKNOWN')[],
    ) {
      const id = randomUUID();
      const subscribers = await Promise.all(
        statuses.map(async () =>
          prisma.newsletterSubscriber.create({
            data: {
              email: `${randomUUID()}@example.test`,
              confirmedAt: new Date(),
              unsubscribeNonce: 'nonce',
            },
          }),
        ),
      );
      await prisma.newsletterCampaign.create({
        data: {
          id,
          documentId: 'news',
          revision: '1',
          subject: 'News',
          text: 'Text',
          html: '<p>Text</p>',
          deliveries: {
            create: subscribers.map((subscriber, i) => ({
              subscriberId: subscriber.id,
              consentNonce: 'nonce',
              status: statuses[i],
            })),
          },
        },
      });
      return id;
    }

    beforeAll(async () => {
      prisma = new PrismaService(config);
      if (
        (await prisma.newsletterCampaign.count()) ||
        (await prisma.newsletterSubscriber.count()) ||
        (await prisma.newsletterEmailSettings.count()) ||
        (await prisma.authEmailSettings.count())
      ) {
        throw new Error(
          'Newsletter settings tests require an empty dedicated database',
        );
      }
      settings = new NewsletterEmailSettingsService(prisma, config);
      messaging = new MessagingService(
        config,
        new AuthEmailSettingsService(prisma, config),
        settings,
      );
      campaigns = new NewsletterCampaignService(
        prisma,
        messaging,
        {
          campaignLink: () => 'https://example.test/unsubscribe',
          validateCampaignConfiguration: () => {},
        } as unknown as NewsletterService,
        {
          load: async () => ({
            subject: 'News',
            text: 'Text',
            html: '<p>Text</p>',
          }),
        } as NewsletterContentService,
      );
    });

    beforeEach(async () => {
      await prisma.newsletterCampaign.deleteMany();
      await prisma.newsletterSubscriber.deleteMany();
      await prisma.newsletterEmailSettings.deleteMany();
      await prisma.authEmailSettings.deleteMany();
      vi.unstubAllGlobals();
    });

    afterAll(async () => {
      vi.unstubAllGlobals();
      if (prisma) {
        await prisma.newsletterCampaign.deleteMany();
        await prisma.newsletterSubscriber.deleteMany();
        await prisma.newsletterEmailSettings.deleteMany();
        await prisma.authEmailSettings.deleteMany();
        await prisma.$disconnect();
      }
    });

    it('uses environment until saved, encrypts and preserves keys, and routes the selected provider', async () => {
      expect(await settings.read()).toMatchObject({
        source: 'environment',
        provider: 'sendgrid',
        from: 'env@example.test',
        apiKeyConfigured: true,
        blockingCampaignIds: [],
      });
      await expect(
        settings.save({
          provider: MessageProvider.Resend,
          from: 'saved@example.test',
        }),
      ).rejects.toThrow('API key is required');
      const fetch = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal('fetch', fetch);
      await messaging.send({
        to: 'user@example.test',
        subject: 'News',
        text: 'Text',
      });
      expect(fetch.mock.calls[0][0]).toBe(
        'https://api.sendgrid.com/v3/mail/send',
      );
      expect(fetch.mock.calls[0][1].headers.authorization).toBe(
        'Bearer env-secret',
      );
      const dto = {
        provider: MessageProvider.Resend,
        from: 'saved@example.test',
        apiKey: 'saved-secret',
      };
      expect(JSON.stringify(await settings.save(dto))).not.toContain(
        dto.apiKey,
      );
      const row = await prisma.newsletterEmailSettings.findUniqueOrThrow({
        where: { id: 'newsletter' },
      });
      expect(row.encryptedApiKey).not.toContain(dto.apiKey);
      await settings.save({
        provider: MessageProvider.Resend,
        from: 'new@example.test',
      });
      await messaging.send({
        to: 'user@example.test',
        subject: 'News',
        text: 'Text',
      });
      expect(fetch.mock.calls[1][0]).toBe('https://api.resend.com/emails');
      expect(fetch.mock.calls[1][1].headers.authorization).toBe(
        'Bearer saved-secret',
      );
      await expect(
        settings.save({ provider: MessageProvider.SendGrid, from: dto.from }),
      ).rejects.toThrow('API key is required');
      const wrongConfig = new ConfigService({
        ...config.get(),
        messaging: {
          ...config.get('messaging'),
          encryptionKey: Buffer.alloc(32, 2).toString('base64'),
        },
      }) as ConfigService<AppConfig, true>;
      const wrong = new NewsletterEmailSettingsService(prisma, wrongConfig);
      await expect(wrong.resolve()).rejects.toThrow('cannot be decrypted');
      await expect(
        wrong.save({ provider: MessageProvider.Resend, from: dto.from }),
      ).rejects.toThrow('cannot be decrypted');
      const campaignId = await campaign(['PENDING']);
      const wrongMessaging = new MessagingService(
        wrongConfig,
        new AuthEmailSettingsService(prisma, wrongConfig),
        wrong,
      );
      const wrongWorker = new NewsletterCampaignService(
        prisma,
        wrongMessaging,
        {} as NewsletterService,
        {} as NewsletterContentService,
      );
      const previousRequests = fetch.mock.calls.length;
      await wrongWorker.processPending();
      expect((await campaigns.status(campaignId)).counts.pending).toBe(1);
      expect(fetch).toHaveBeenCalledTimes(previousRequests);
    });

    it('keeps SMTP credentials encrypted and independent for authentication and newsletters', async () => {
      const auth = new AuthEmailSettingsService(prisma, config);
      const smtp = {
        provider: MessageProvider.Smtp,
        from: 'news@example.test',
        host: 'smtp.example.test',
        port: 587,
        secure: false,
        username: 'news-user-secret',
        password: 'news-password-secret',
      };
      await expect(
        settings.save({ ...smtp, username: undefined }),
      ).rejects.toThrow('username and password');
      const result = await settings.save(smtp);
      expect(result).toMatchObject({
        provider: 'smtp',
        host: smtp.host,
        port: 587,
        secure: false,
        usernameConfigured: true,
        passwordConfigured: true,
        apiKeyConfigured: false,
      });
      expect(JSON.stringify(result)).not.toContain('secret');
      const row = await prisma.newsletterEmailSettings.findUniqueOrThrow({
        where: { id: 'newsletter' },
      });
      expect(JSON.stringify(row)).not.toContain('secret');
      await settings.save({
        ...smtp,
        username: undefined,
        password: undefined,
        from: 'other@example.test',
      });
      expect(await settings.resolve()).toMatchObject({
        username: smtp.username,
        password: smtp.password,
      });
      await expect(
        settings.save({ provider: MessageProvider.Resend, from: smtp.from }),
      ).rejects.toThrow('API key is required');
      await auth.save({
        ...smtp,
        provider: 'smtp',
        username: 'auth-user-secret',
        password: 'auth-password-secret',
      });
      const authRow = await prisma.authEmailSettings.findUniqueOrThrow({
        where: { id: 'auth' },
      });
      expect(JSON.stringify(authRow)).not.toContain('secret');
      expect(await auth.resolve()).toMatchObject({
        provider: 'smtp',
        username: 'auth-user-secret',
        password: 'auth-password-secret',
      });
      expect(await settings.resolve()).toMatchObject({
        username: smtp.username,
        password: smtp.password,
      });
      await prisma.authEmailSettings.delete({ where: { id: 'auth' } });
    });

    it('allows configuration repair before any send, and requires cancellation after a partial or unknown outcome', async () => {
      const id = await campaign(['PENDING']);
      const emptyConfig = new ConfigService({
        database: { url: databaseUrl },
        messaging: { ...config.get('messaging'), apiKey: '' },
      }) as ConfigService<AppConfig, true>;
      const emptySettings = new NewsletterEmailSettingsService(
        prisma,
        emptyConfig,
      );
      const emptyMessaging = new MessagingService(
        emptyConfig,
        new AuthEmailSettingsService(prisma, emptyConfig),
        emptySettings,
      );
      const blockedWorker = new NewsletterCampaignService(
        prisma,
        emptyMessaging,
        {} as NewsletterService,
        {} as NewsletterContentService,
      );
      await blockedWorker.processPending();
      expect((await campaigns.status(id)).counts.pending).toBe(1);
      await settings.save({
        provider: MessageProvider.Resend,
        from: 'saved@example.test',
        apiKey: 'key',
      });
      await prisma.newsletterDelivery.updateMany({
        where: { campaignId: id },
        data: { status: 'UNKNOWN' },
      });
      const pending = await prisma.newsletterSubscriber.create({
        data: {
          email: `${randomUUID()}@example.test`,
          confirmedAt: new Date(),
          unsubscribeNonce: 'nonce',
        },
      });
      await prisma.newsletterDelivery.create({
        data: {
          campaignId: id,
          subscriberId: pending.id,
          consentNonce: 'nonce',
        },
      });
      const accepted = await prisma.newsletterSubscriber.create({
        data: {
          email: `${randomUUID()}@example.test`,
          confirmedAt: new Date(),
          unsubscribeNonce: 'nonce',
        },
      });
      await prisma.newsletterDelivery.create({
        data: {
          campaignId: id,
          subscriberId: accepted.id,
          consentNonce: 'nonce',
          status: 'ACCEPTED',
        },
      });
      expect((await settings.read()).blockingCampaignIds).toEqual([id]);
      await expect(
        settings.save({
          provider: MessageProvider.SendGrid,
          from: 'new@example.test',
          apiKey: 'new',
        }),
      ).rejects.toThrow('Cancel the partially sent');
      expect(await campaigns.cancel(id)).toEqual({ cancelled: true });
      expect(await campaigns.cancel(id)).toEqual({ cancelled: true });
      expect(await campaigns.status(id)).toMatchObject({
        status: 'cancelled',
        counts: { accepted: 1, unknown: 1, skipped: 1 },
      });

      await expect(
        campaigns.retry(id, {
          requestId: randomUUID(),
          acknowledgePossibleDuplicates: true,
        }),
      ).rejects.toThrow('cannot be retried');
      await settings.save({
        provider: MessageProvider.SendGrid,
        from: 'new@example.test',
        apiKey: 'new',
      });
      expect((await settings.read()).blockingCampaignIds).toEqual([]);
      await campaigns.processPending();
      expect((await campaigns.status(id)).counts.unknown).toBe(1);
    });

    it('waits for a concurrent claim before deciding whether a settings edit is safe', async () => {
      const id = await campaign(['PENDING']);
      let release!: () => void;
      let acquired!: () => void;
      const held = new Promise<void>((resolve) => {
        acquired = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const claim = prisma.$transaction(async (tx) => {
        await lockNewsletterSettings(tx);
        await tx.newsletterDelivery.updateMany({
          where: { campaignId: id, status: 'PENDING' },
          data: { status: 'SENDING', attemptId: randomUUID() },
        });
        acquired();
        await gate;
      });
      await held;
      let settled = false;
      const save = settings
        .save({
          provider: MessageProvider.Resend,
          from: 'saved@example.test',
          apiKey: 'key',
        })
        .then(
          () => {
            settled = true;
            return null;
          },
          (error: Error) => {
            settled = true;
            return error;
          },
        );
      await new Promise((resolve) => setTimeout(resolve, 100));
      try {
        expect(settled).toBe(false);
      } finally {
        release();
        await claim;
      }
      expect((await save)?.message).toContain('Cancel the partially sent');
      expect(await prisma.newsletterEmailSettings.count()).toBe(0);
    });

    it('serializes competing claims, saves and cancellation without changing an in-flight sender', async () => {
      const id = await campaign(['PENDING']);
      let started!: () => void;
      let finish!: (value: { ok: boolean }) => void;
      const sent = new Promise<void>((resolve) => {
        started = resolve;
      });
      const response = new Promise<{ ok: boolean }>((resolve) => {
        finish = resolve;
      });
      const fetch = vi.fn().mockImplementation(() => {
        started();
        return response;
      });
      vi.stubGlobal('fetch', fetch);
      const running = campaigns.processPending();
      await sent;
      try {
        await expect(
          settings.save({
            provider: MessageProvider.Resend,
            from: 'new@example.test',
            apiKey: 'new',
          }),
        ).rejects.toThrow('Cancel the partially sent');
        await expect(campaigns.cancel(id)).rejects.toThrow('in-flight');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][1].headers.authorization).toBe(
          'Bearer env-secret',
        );
      } finally {
        finish({ ok: true });
        await running;
      }
      expect((await campaigns.status(id)).counts.accepted).toBe(1);
      await settings.save({
        provider: MessageProvider.Resend,
        from: 'new@example.test',
        apiKey: 'new',
      });
    });
  },
);
