import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configuration } from '../config/configuration';
import { MessagingService } from './messaging.service';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import type { PrismaService } from '../database/prisma.service';
import { NewsletterEmailSettingsService } from './newsletter-email-settings.service';

describe('MessagingService', () => {
  function makeService() {
    const config = new ConfigService(configuration());
    const prisma = {
      authEmailSettings: { findUnique: vi.fn().mockResolvedValue(null) },
      newsletterEmailSettings: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    return new MessagingService(
      config,
      new AuthEmailSettingsService(prisma as unknown as PrismaService, config),
      new NewsletterEmailSettingsService(
        prisma as unknown as PrismaService,
        config,
      ),
    );
  }
  function setup(provider: string) {
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
    vi.stubEnv('JWT_ACCESS_SECRET', 'access');
    vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
    vi.stubEnv('AUTH_CODE_SECRET', 'code');
    vi.stubEnv('MESSAGE_PROVIDER', provider);
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'sendgrid-key');
    vi.stubEnv('RESEND_API_KEY', 'resend-key');
  }
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['sendgrid', 'resend'])(
    'sends auth through Resend regardless of %s newsletter provider',
    async (provider) => {
      setup(provider);
      const fetch = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal('fetch', fetch);
      const message = {
        to: 'recipient@example.test',
        subject: 'Verify',
        text: 'Code 123456',
      };
      await makeService().sendAuth(message);
      expect(fetch).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          method: 'POST',
          headers: {
            authorization: 'Bearer resend-key',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ from: 'sender@example.test', ...message }),
        }),
      );
    },
  );

  it.each(['sendgrid', 'resend'])(
    'preserves %s non-auth delivery and errors',
    async (provider) => {
      setup(provider);
      const fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: true })
        .mockResolvedValueOnce({ ok: false, status: 503 });
      vi.stubGlobal('fetch', fetch);
      const message = {
        to: 'recipient@example.test',
        subject: 'News',
        text: 'Hello',
        html: '<p>Hello</p>',
      };
      const service = makeService();
      await service.send(message);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      if (provider === 'sendgrid') {
        expect(body.content).toEqual([
          { type: 'text/plain', value: 'Hello' },
          { type: 'text/html', value: '<p>Hello</p>' },
        ]);
      } else {
        expect(body).toMatchObject(message);
      }
      await expect(service.send(message)).rejects.toThrow('HTTP 503');
    },
  );

  it('does not expose provider errors or message details on authentication failures', async () => {
    setup('resend');
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('secret and code')),
    );
    await expect(
      makeService().sendAuth({
        to: 'recipient@example.test',
        subject: 'Verify',
        text: 'secret code',
      }),
    ).rejects.toThrow('Resend authentication email delivery failed');
    // The address is masked and the raw error, which could hold anything, is named only by type.
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Resend authentication email delivery failed for r***@e***.test: Error',
    );
  });

  it('logs what the provider said when it turns an authentication email away', async () => {
    setup('resend');
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 422 })),
    );
    await expect(
      makeService().sendAuth({
        to: 'recipient@example.test',
        subject: 'Verify',
        text: 'secret code',
      }),
    ).rejects.toThrow('Resend authentication email delivery failed');
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Resend authentication email delivery failed for r***@e***.test: Resend returned HTTP 422',
    );
  });
});
