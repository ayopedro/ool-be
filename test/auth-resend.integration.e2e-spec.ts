import { ConfigService } from '@nestjs/config';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailSettingsService } from '../src/messaging/auth-email-settings.service';
import { MessagingService } from '../src/messaging/messaging.service';
import { NewsletterEmailSettingsService } from '../src/messaging/newsletter-email-settings.service';
import { NewsletterCampaignService } from '../src/newsletter/newsletter-campaign.service';
import type { NewsletterService } from '../src/newsletter/newsletter.service';
import type { NewsletterContentService } from '../src/newsletter/newsletter-content.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('Resend delivery with PostgreSQL', () => {
  let prisma: PrismaService;
  let server: Server;
  let endpoint: string;
  let ownsSettings = false;
  let dropResponse = false;
  const requests: { authorization: string | undefined; body: string }[] = [];
  const campaignId = randomUUID();
  const subscriberId = randomUUID();
  const nativeFetch = globalThis.fetch;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('JWT_ACCESS_SECRET', 'access');
    vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
    vi.stubEnv('AUTH_CODE_SECRET', 'code');
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('MESSAGE_PROVIDER', 'resend');
    vi.stubEnv('MESSAGE_FROM', 'environment@example.test');
    vi.stubEnv('RESEND_API_KEY', 'environment-key');
    vi.stubEnv(
      'SMTP_SETTINGS_ENCRYPTION_KEY',
      Buffer.alloc(32, 1).toString('base64'),
    );
    prisma = new PrismaService(
      new ConfigService<AppConfig, true>(configuration()),
    );
    if (await prisma.authEmailSettings.findUnique({ where: { id: 'auth' } })) {
      throw new Error('Resend integration test requires an isolated database');
    }
    server = createServer((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        requests.push({ authorization: req.headers.authorization, body });
        if (dropResponse) req.socket.destroy();
        else
          res
            .writeHead(200, { 'content-type': 'application/json' })
            .end('{"id":"test"}');
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/emails`;
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (url !== 'https://api.resend.com/emails')
        throw new Error('Unexpected external request');
      return nativeFetch(endpoint, init);
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.newsletterCampaign.deleteMany({ where: { id: campaignId } });
      await prisma.newsletterSubscriber.deleteMany({
        where: { id: subscriberId },
      });
      if (ownsSettings)
        await prisma.authEmailSettings.deleteMany({ where: { id: 'auth' } });
      await prisma.$disconnect();
    }
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('blocks legacy SMTP settings until explicitly reconfigured, without deleting their credentials', async () => {
    await prisma.authEmailSettings.create({
      data: {
        id: 'auth',
        from: 'old@example.test',
        host: 'smtp.example.test',
        port: 587,
        secure: false,
        encryptedUsername: 'legacy-user',
        encryptedPassword: 'legacy-password',
      },
    });
    ownsSettings = true;
    const config = new ConfigService<AppConfig, true>(configuration());
    const settings = new AuthEmailSettingsService(prisma, config);
    const messaging = new MessagingService(
      config,
      settings,
      new NewsletterEmailSettingsService(prisma, config),
    );
    const message = {
      to: 'recipient@example.test',
      subject: 'Verify',
      text: 'Code 123456',
    };
    expect(await settings.read()).toMatchObject({
      source: 'reconfiguration_required',
      apiKeyConfigured: false,
    });
    await expect(messaging.sendAuth(message)).rejects.toThrow(
      'require Resend reconfiguration',
    );
    expect(requests).toHaveLength(0);
    await settings.save({ from: 'saved@example.test', apiKey: 'saved-key' });
    const stored = await prisma.authEmailSettings.findUniqueOrThrow({
      where: { id: 'auth' },
    });
    expect(stored.encryptedApiKey).not.toContain('saved-key');
    expect(stored.encryptedUsername).toBe('legacy-user');
    expect(stored.encryptedPassword).toBe('legacy-password');
    await messaging.sendAuth(message);
    expect(requests[0]).toEqual({
      authorization: 'Bearer saved-key',
      body: JSON.stringify({ from: 'saved@example.test', ...message }),
    });
  });

  it('marks a lost newsletter provider response unknown and does not retry it', async () => {
    await prisma.newsletterSubscriber.create({
      data: {
        id: subscriberId,
        email: `${subscriberId}@example.test`,
        confirmedAt: new Date(),
        unsubscribeNonce: 'nonce',
      },
    });
    await prisma.newsletterCampaign.create({
      data: {
        id: campaignId,
        documentId: 'test',
        revision: 'test',
        subject: 'News',
        text: 'Text',
        html: '<p>Text</p>',
        deliveries: { create: { subscriberId, consentNonce: 'nonce' } },
      },
    });
    const config = new ConfigService<AppConfig, true>(configuration());
    const messaging = new MessagingService(
      config,
      new AuthEmailSettingsService(prisma, config),
      new NewsletterEmailSettingsService(prisma, config),
    );
    const campaigns = new NewsletterCampaignService(
      prisma,
      messaging,
      {
        campaignLink: () => 'https://example.test/unsubscribe',
      } as NewsletterService,
      {} as NewsletterContentService,
    );
    dropResponse = true;
    await campaigns.processPending();
    expect(
      (
        await prisma.newsletterDelivery.findFirstOrThrow({
          where: { campaignId },
        })
      ).status,
    ).toBe('UNKNOWN');
    const count = requests.length;
    await campaigns.processPending();
    expect(requests).toHaveLength(count);
    expect(requests.at(-1)?.authorization).toBe('Bearer environment-key');
  });
});
