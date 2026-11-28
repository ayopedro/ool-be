import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configuration } from '../config/configuration';
import { MessagingService } from './messaging.service';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import type { PrismaService } from '../database/prisma.service';

const smtp = vi.hoisted(() => ({
  sendMail: vi.fn(),
  verify: vi.fn(),
  createTransport: vi.fn(),
}));
vi.mock('nodemailer', () => ({
  createTransport: smtp.createTransport,
}));

describe('MessagingService', () => {
  function makeService() {
    const config = new ConfigService(configuration());
    const prisma = {
      authEmailSettings: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    return new MessagingService(
      config,
      new AuthEmailSettingsService(prisma as unknown as PrismaService, config),
    );
  }
  beforeEach(() => {
    smtp.sendMail.mockReset().mockResolvedValue({
      accepted: ['recipient@example.test'],
      rejected: [],
    });
    smtp.verify.mockReset().mockResolvedValue(true);
    smtp.createTransport
      .mockReset()
      .mockReturnValue({ sendMail: smtp.sendMail, verify: smtp.verify });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['sandbox.smtp.mailtrap.io', '2525', 'false'],
    ['smtp.sendgrid.net', '587', 'false'],
    ['smtp.resend.com', '465', 'true'],
  ])(
    'sends authentication mail securely through %s',
    async (host, port, secure) => {
      vi.stubEnv('APP_ENV', 'local');
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
      vi.stubEnv('JWT_ACCESS_SECRET', 'access');
      vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
      vi.stubEnv('AUTH_CODE_SECRET', 'code');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
      vi.stubEnv('MESSAGE_PROVIDER', 'mailtrap');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('SMTP_HOST', host);
      vi.stubEnv('SMTP_PORT', port);
      vi.stubEnv('SMTP_SECURE', secure);
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      const service = makeService();
      const message = {
        to: 'recipient@example.test',
        subject: 'Verify',
        text: 'Code 123456',
      };
      await service.sendAuth(message);
      expect(smtp.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          host,
          port: Number(port),
          secure: secure === 'true',
          requireTLS: secure === 'false',
          auth: { user: 'test-user', pass: 'test-password' },
        }),
      );
      expect(smtp.sendMail).toHaveBeenCalledWith({
        from: 'sender@example.test',
        ...message,
      });
      expect(fetch).not.toHaveBeenCalled();
      await expect(service.send(message)).rejects.toThrow(
        'Mailtrap SMTP settings',
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('surfaces SMTP failures without exposing provider details or falling back', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
    vi.stubEnv('JWT_ACCESS_SECRET', 'access');
    vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
    vi.stubEnv('AUTH_CODE_SECRET', 'code');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'provider-key');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const service = makeService();
    const message = {
      to: 'recipient@example.test',
      subject: 'Verify',
      text: '123456',
    };
    smtp.sendMail.mockRejectedValueOnce(new Error('secret and code 123456'));
    await expect(service.sendAuth(message)).rejects.toThrow(
      'SMTP authentication email delivery failed',
    );
    smtp.sendMail.mockResolvedValueOnce({
      accepted: [],
      rejected: [message.to],
    });
    await expect(service.sendAuth(message)).rejects.toThrow(
      'SMTP authentication email delivery failed',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['EAUTH', 'authentication'],
    ['ETLS', 'TLS'],
    ['ETIMEDOUT', 'timeout'],
    ['ECONNECTION', 'connection'],
    ['EDNS', 'connection'],
    ['EENVELOPE', 'sender/recipient'],
    ['EMESSAGE', 'message delivery'],
    ['private provider response', 'unknown'],
  ])('logs a fixed category for SMTP error %s', async (code, category) => {
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
    vi.stubEnv('JWT_ACCESS_SECRET', 'access');
    vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
    vi.stubEnv('AUTH_CODE_SECRET', 'code');
    vi.stubEnv('MESSAGE_PROVIDER', 'mailtrap');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    smtp.sendMail.mockRejectedValueOnce(
      Object.assign(new Error('private password and message'), {
        code,
        response: 'private provider response',
      }),
    );
    await expect(
      makeService().sendAuth({
        to: 'recipient@example.test',
        subject: 'Secret subject',
        text: 'Secret code',
      }),
    ).rejects.toThrow('SMTP authentication email delivery failed');
    expect(log).toHaveBeenCalledExactlyOnceWith(
      `SMTP authentication email failure category: ${category}`,
    );
  });

  it('categorizes rejected recipients without logging their addresses', async () => {
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
    vi.stubEnv('JWT_ACCESS_SECRET', 'access');
    vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
    vi.stubEnv('AUTH_CODE_SECRET', 'code');
    vi.stubEnv('MESSAGE_PROVIDER', 'mailtrap');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    smtp.sendMail.mockResolvedValueOnce({
      accepted: [],
      rejected: ['recipient@example.test'],
    });
    await expect(
      makeService().sendAuth({
        to: 'recipient@example.test',
        subject: 'Secret subject',
        text: 'Secret code',
      }),
    ).rejects.toThrow('SMTP authentication email delivery failed');
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'SMTP authentication email failure category: sender/recipient',
    );
  });

  it.each(['sendgrid', 'resend'] as const)(
    'sends both HTML and text through %s',
    async (provider) => {
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
      vi.stubEnv('JWT_ACCESS_SECRET', 'access');
      vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
      vi.stubEnv('AUTH_CODE_SECRET', 'code');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
      vi.stubEnv('MESSAGE_PROVIDER', provider);
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('SENDGRID_API_KEY', 'token');
      vi.stubEnv('RESEND_API_KEY', 'token');
      const fetch = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal('fetch', fetch);
      const service = makeService();
      await service.send({
        to: 'recipient@example.test',
        subject: 'News',
        text: 'Hello',
        html: '<p>Hello</p>',
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      if (provider === 'sendgrid') {
        expect(body.content).toEqual([
          { type: 'text/plain', value: 'Hello' },
          { type: 'text/html', value: '<p>Hello</p>' },
        ]);
      } else {
        expect(body).toMatchObject({ text: 'Hello', html: '<p>Hello</p>' });
      }
    },
  );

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
      const service = makeService();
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
    'sends %s messages through Mailtrap SMTP and surfaces failures',
    async (appEnv) => {
      vi.stubEnv('APP_ENV', appEnv);
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
      vi.stubEnv('JWT_ACCESS_SECRET', 'access');
      vi.stubEnv('JWT_REFRESH_SECRET', 'refresh');
      vi.stubEnv('AUTH_CODE_SECRET', 'code');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
      vi.stubEnv('MESSAGE_PROVIDER', 'mailtrap');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('MAILTRAP_HOST', 'sandbox.smtp.mailtrap.io');
      vi.stubEnv('MAILTRAP_PORT', '2525');
      vi.stubEnv('MAILTRAP_SECURE', 'false');
      vi.stubEnv('MAILTRAP_USERNAME', 'sandbox-user');
      vi.stubEnv('MAILTRAP_PASSWORD', 'sandbox-password');
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      const service = makeService();
      const message = {
        to: 'recipient@example.test',
        subject: 'Test',
        text: 'message',
      };

      await service.send(message);
      expect(smtp.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          host: 'sandbox.smtp.mailtrap.io',
          port: 2525,
          secure: false,
          requireTLS: true,
          auth: { user: 'sandbox-user', pass: 'sandbox-password' },
        }),
      );
      expect(smtp.sendMail).toHaveBeenCalledWith({
        from: 'sender@example.test',
        ...message,
      });
      expect(fetch).not.toHaveBeenCalled();
      smtp.verify.mockRejectedValueOnce(new Error('secret verify failure'));
      await expect(service.send(message)).rejects.toThrow(
        'Mailtrap SMTP connection verification failed',
      );
      expect(smtp.sendMail).toHaveBeenCalledTimes(1);
      smtp.sendMail.mockRejectedValueOnce(new Error('secret send failure'));
      await expect(service.send(message)).rejects.toThrow(
        'Mailtrap SMTP email delivery failed',
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
