import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configuration } from '../config/configuration';
import { MessagingService } from './messaging.service';

describe('MessagingService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(['sendgrid', 'resend'] as const)(
    'sends through %s and surfaces failures',
    async (provider) => {
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
      vi.stubEnv('JWT_ACCESS_SECRET', 'access');
      vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
      vi.stubEnv('AUTH_CODE_SECRET', 'code');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
      vi.stubEnv('MESSAGE_PROVIDER', provider);
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv(
        provider === 'sendgrid' ? 'SENDGRID_API_KEY' : 'RESEND_API_KEY',
        'provider-key',
      );
      const fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: true })
        .mockResolvedValueOnce({ ok: false, status: 503 });
      vi.stubGlobal('fetch', fetch);
      const service = new MessagingService(new ConfigService(configuration()));
      const message = {
        to: 'recipient@example.test',
        subject: 'Test',
        text: 'message',
      };
      await service.send(message);
      expect(fetch).toHaveBeenCalledWith(
        provider === 'sendgrid'
          ? 'https://api.sendgrid.com/v3/mail/send'
          : 'https://api.resend.com/emails',
        expect.objectContaining({ method: 'POST' }),
      );
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      if (provider === 'sendgrid') {
        expect(body.personalizations[0].to[0].email).toBe(message.to);
        expect(body.content[0].value).toBe(message.text);
      } else {
        expect(body).toMatchObject(message);
      }
      await expect(service.send(message)).rejects.toThrow('HTTP 503');
    },
  );

  it.each(['local', 'staging'])(
    'sends %s messages only to the Mailtrap sandbox and surfaces failures',
    async (appEnv) => {
      vi.stubEnv('APP_ENV', appEnv);
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
      vi.stubEnv('JWT_ACCESS_SECRET', 'access');
      vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
      vi.stubEnv('AUTH_CODE_SECRET', 'code');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
      vi.stubEnv('MESSAGE_PROVIDER', 'mailtrap');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('MAILTRAP_API_TOKEN', 'sandbox-token');
      vi.stubEnv('MAILTRAP_SANDBOX_ID', '12345');
      const fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: true })
        .mockResolvedValueOnce({ ok: false, status: 503 })
        .mockRejectedValueOnce(new Error('network error'));
      vi.stubGlobal('fetch', fetch);
      const service = new MessagingService(new ConfigService(configuration()));
      const message = {
        to: 'recipient@example.test',
        subject: 'Test',
        text: 'message',
      };

      await service.send(message);
      expect(fetch).toHaveBeenCalledWith(
        'https://sandbox.api.mailtrap.io/api/send/12345',
        expect.objectContaining({
          method: 'POST',
          headers: {
            authorization: 'Bearer sandbox-token',
            'content-type': 'application/json',
          },
          signal: expect.any(AbortSignal),
        }),
      );
      expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
        from: { email: 'sender@example.test' },
        to: [{ email: message.to }],
        subject: message.subject,
        text: message.text,
      });
      await expect(service.send(message)).rejects.toThrow(
        'Mailtrap returned HTTP 503',
      );
      await expect(service.send(message)).rejects.toThrow('network error');
    },
  );
});
