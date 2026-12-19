import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration';
import type { AuthEmailSettingsService } from './auth-email-settings.service';
import { authenticationEmailHtml } from './email-templates';
import { MessageProvider } from './message-provider.enum';
import { MessagingService } from './messaging.service';
import type { NewsletterEmailSettingsService } from './newsletter-email-settings.service';

const sendMail = vi.fn();
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail }) },
}));

function service(newsletter: object) {
  return new MessagingService(
    {} as ConfigService<AppConfig, true>,
    {} as AuthEmailSettingsService,
    {
      resolve: () => Promise.resolve(newsletter),
    } as unknown as NewsletterEmailSettingsService,
  );
}

const message = {
  to: 'person@example.test',
  subject: 'Code',
  text: 'Code',
  html: authenticationEmailHtml(true, '123456'),
};

describe('inline logo delivery', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('embeds the logos as cid attachments over SMTP', async () => {
    sendMail.mockResolvedValue({ accepted: [message.to] });
    await service({
      provider: MessageProvider.Smtp,
      from: 'sender@example.test',
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      username: 'u',
      password: 'p',
    }).send(message);
    expect(sendMail.mock.calls[0][0].attachments).toEqual([
      {
        filename: 'rccg-logo.png',
        content: expect.any(Buffer),
        contentType: 'image/png',
        cid: 'rccg-logo',
      },
      {
        filename: 'oasis-logo-white.png',
        content: expect.any(Buffer),
        contentType: 'image/png',
        cid: 'oasis-logo',
      },
    ]);
  });

  it('embeds the logos as inline attachments with SendGrid', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetch);
    await service({
      provider: MessageProvider.SendGrid,
      from: 'sender@example.test',
      apiKey: 'key',
    }).send(message);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.attachments).toEqual([
      {
        content: expect.stringMatching(/^iVBORw0KGgo/),
        filename: 'rccg-logo.png',
        type: 'image/png',
        disposition: 'inline',
        content_id: 'rccg-logo',
      },
      {
        content: expect.stringMatching(/^iVBORw0KGgo/),
        filename: 'oasis-logo-white.png',
        type: 'image/png',
        disposition: 'inline',
        content_id: 'oasis-logo',
      },
    ]);
  });

  it('sends no attachments for plain-text messages', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetch);
    await service({
      provider: MessageProvider.Resend,
      from: 'sender@example.test',
      apiKey: 'key',
    }).send({ to: message.to, subject: 'Hi', text: 'Hi' });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty(
      'attachments',
    );
  });
});
