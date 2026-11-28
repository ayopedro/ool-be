import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:tls';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AUTH_PURPOSE } from '../src/auth/auth.constants';
import type { AuthTokenStore } from '../src/auth/auth-token.store';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { AuthEmailSettingsService } from '../src/messaging/auth-email-settings.service';
import { MessagingService } from '../src/messaging/messaging.service';
import { NewsletterCampaignService } from '../src/newsletter/newsletter-campaign.service';
import type { NewsletterService } from '../src/newsletter/newsletter.service';
import type { NewsletterContentService } from '../src/newsletter/newsletter-content.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
const cert = process.env.TEST_SMTP_CERT;
const key = process.env.TEST_SMTP_KEY;

describe.skipIf(!databaseUrl || !cert || !key)(
  'authentication SMTP with PostgreSQL and TLS',
  () => {
    let prisma: PrismaService;
    let server: ReturnType<typeof createServer>;
    let port: number;
    let ownsSettings = false;
    const campaignId = randomUUID();
    const subscriberId = randomUUID();
    const messages: string[] = [];
    const users: string[] = [];
    let rejectAuthentication = false;
    let dropAfterData = false;

    beforeAll(async () => {
      server = createServer(
        { cert: readFileSync(cert!), key: readFileSync(key!) },
        (socket) => {
          let buffer = '';
          let data: string[] | null = null;
          socket.write('220 localhost ESMTP test\r\n');
          socket.on('data', (chunk) => {
            buffer += chunk.toString();
            let end: number;
            while ((end = buffer.indexOf('\r\n')) !== -1) {
              const line = buffer.slice(0, end);
              buffer = buffer.slice(end + 2);
              if (data) {
                if (line === '.') {
                  messages.push(data.join('\n'));
                  data = null;
                  if (dropAfterData) socket.destroy();
                  else socket.write('250 queued\r\n');
                } else data.push(line);
              } else if (line.startsWith('EHLO')) {
                socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
              } else if (line.startsWith('AUTH PLAIN ')) {
                users.push(
                  Buffer.from(line.slice(11), 'base64')
                    .toString()
                    .split('\0')[1],
                );
                socket.write(
                  rejectAuthentication
                    ? '535 authentication failed\r\n'
                    : '235 authenticated\r\n',
                );
              } else if (
                line.startsWith('MAIL FROM:') ||
                line.startsWith('RCPT TO:')
              ) {
                socket.write('250 OK\r\n');
              } else if (line === 'DATA') {
                data = [];
                socket.write('354 send data\r\n');
              } else if (line === 'QUIT') {
                socket.end('221 bye\r\n');
              } else {
                socket.write('500 unsupported\r\n');
              }
            }
          });
        },
      );
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      port = (server.address() as AddressInfo).port;
      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('JWT_ACCESS_SECRET', 'access');
      vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
      vi.stubEnv('AUTH_CODE_SECRET', 'code-secret');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
      vi.stubEnv('APP_ENV', 'local');
      vi.stubEnv('MESSAGE_PROVIDER', 'mailtrap');
      vi.stubEnv('MESSAGE_FROM', 'environment@example.test');
      vi.stubEnv('MAILTRAP_HOST', '127.0.0.1');
      vi.stubEnv('MAILTRAP_PORT', String(port));
      vi.stubEnv('MAILTRAP_SECURE', 'true');
      vi.stubEnv('MAILTRAP_USERNAME', 'mailtrap-user');
      vi.stubEnv('MAILTRAP_PASSWORD', 'mailtrap-password');
      vi.stubEnv('SMTP_HOST', '127.0.0.1');
      vi.stubEnv('SMTP_PORT', String(port));
      vi.stubEnv('SMTP_SECURE', 'true');
      vi.stubEnv('SMTP_USERNAME', 'environment-user');
      vi.stubEnv('SMTP_PASSWORD', 'environment-password');
      vi.stubEnv(
        'SMTP_SETTINGS_ENCRYPTION_KEY',
        Buffer.alloc(32, 1).toString('base64'),
      );
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      if (
        await prisma.authEmailSettings.findUnique({ where: { id: 'auth' } })
      ) {
        throw new Error('SMTP integration test requires an isolated database');
      }
    });

    afterAll(async () => {
      if (prisma) {
        await prisma.newsletterCampaign.deleteMany({
          where: { id: campaignId },
        });
        await prisma.newsletterSubscriber.deleteMany({
          where: { id: subscriberId },
        });
        if (ownsSettings) {
          await prisma.authEmailSettings.deleteMany({ where: { id: 'auth' } });
        }
        await prisma.$disconnect();
      }
      if (server)
        await new Promise<void>((resolve) => server.close(() => resolve()));
      vi.unstubAllEnvs();
    });

    it('saves encrypted settings and sends a real auth email using saved credentials', async () => {
      const config = new ConfigService<AppConfig, true>(configuration());
      const settings = new AuthEmailSettingsService(prisma, config);
      await settings.save({
        from: 'saved@example.test',
        host: '127.0.0.1',
        port,
        secure: true,
        username: 'saved-user',
        password: 'saved-password',
      });
      ownsSettings = true;
      const stored = await prisma.authEmailSettings.findUniqueOrThrow({
        where: { id: 'auth' },
      });
      expect(stored.encryptedPassword).not.toContain('saved-password');
      expect(stored.encryptedUsername).not.toContain('saved-user');
      const messaging = new MessagingService(config, settings);
      const tokens = {
        getChallenge: vi.fn().mockResolvedValue({
          id: 'challenge',
          userId: 'user',
          purpose: AUTH_PURPOSE.VERIFY_EMAIL,
        }),
        setCode: vi.fn().mockResolvedValue(true),
      };
      const usersPrisma = {
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValue({ email: 'recipient@example.test' }),
        },
      };
      const processor = new AuthEmailProcessor(
        usersPrisma as unknown as PrismaService,
        config,
        messaging,
        tokens as unknown as AuthTokenStore,
      );
      await processor.process({ data: { challengeId: 'challenge' } } as Job<{
        challengeId: string;
      }>);
      expect(users).toEqual(['saved-user']);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('From: saved@example.test');
      expect(messages[0]).toMatch(/verification code is \d{6}/);
      await messaging.send({
        to: 'recipient@example.test',
        subject: 'News',
        text: 'News',
      });
      expect(users.slice(1)).toEqual(['mailtrap-user', 'mailtrap-user']);
      expect(messages).toHaveLength(2);
      expect(messages[1]).toContain('From: environment@example.test');
    });

    it('keeps newsletter delivery pending when SMTP verification fails', async () => {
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
      );
      const newsletter = {
        campaignLink: () => 'https://example.test/unsubscribe',
      };
      const campaigns = new NewsletterCampaignService(
        prisma,
        messaging,
        newsletter as NewsletterService,
        {} as NewsletterContentService,
      );
      rejectAuthentication = true;
      try {
        await campaigns.processPending();
      } finally {
        rejectAuthentication = false;
      }
      const delivery = await prisma.newsletterDelivery.findFirstOrThrow({
        where: { campaignId },
      });
      expect(delivery.status).toBe('PENDING');
      expect(delivery.attemptId).toBeNull();
    });

    it('marks a submission with a lost SMTP response unknown instead of retrying it', async () => {
      const config = new ConfigService<AppConfig, true>(configuration());
      const messaging = new MessagingService(
        config,
        new AuthEmailSettingsService(prisma, config),
      );
      const newsletter = {
        campaignLink: () => 'https://example.test/unsubscribe',
      };
      const campaigns = new NewsletterCampaignService(
        prisma,
        messaging,
        newsletter as NewsletterService,
        {} as NewsletterContentService,
      );
      dropAfterData = true;
      try {
        await campaigns.processPending();
      } finally {
        dropAfterData = false;
      }
      const delivery = await prisma.newsletterDelivery.findFirstOrThrow({
        where: { campaignId },
      });
      expect(delivery.status).toBe('UNKNOWN');
      const sentCount = messages.length;
      await campaigns.processPending();
      expect(messages).toHaveLength(sentCount);
    });
  },
);
