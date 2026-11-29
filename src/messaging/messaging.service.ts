import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import { MessageProvider } from './message-provider.enum';
import type { Prisma } from '../generated/prisma/client';
import { NewsletterEmailSettingsService } from './newsletter-email-settings.service';
import nodemailer from 'nodemailer';
import { inlineImagesFor } from './email-templates';

export interface Message {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

interface MessageSender {
  send(message: Message): Promise<void>;
}

export type PreparedMessageSender = (message: Message) => Promise<void>;
export class MessageConfigurationError extends ServiceUnavailableException {}

async function providerRequest(
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error('Newsletter email provider request failed');
  }
}

/** Leaves the field out entirely when there is nothing to attach. */
function withAttachments<T>(attachments: T[]) {
  return attachments.length ? { attachments } : {};
}

class SendGridProvider implements MessageSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: Message): Promise<void> {
    const response = await providerRequest(
      'https://api.sendgrid.com/v3/mail/send',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: message.to }] }],
          from: { email: this.from },
          subject: message.subject,
          content: [
            { type: 'text/plain', value: message.text },
            ...(message.html
              ? [{ type: 'text/html', value: message.html }]
              : []),
          ],
          ...withAttachments(
            inlineImagesFor(message.html).map((image) => ({
              content: image.content.toString('base64'),
              filename: image.filename,
              type: image.contentType,
              disposition: 'inline',
              content_id: image.cid,
            })),
          ),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok)
      throw new Error(`SendGrid returned HTTP ${response.status}`);
  }
}

class ResendProvider implements MessageSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: Message): Promise<void> {
    const response = await providerRequest('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        ...message,
        ...withAttachments(
          inlineImagesFor(message.html).map((image) => ({
            content: image.content.toString('base64'),
            filename: image.filename,
            content_id: image.cid,
          })),
        ),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(`Resend returned HTTP ${response.status}`);
  }
}

class SmtpProvider implements MessageSender {
  constructor(
    private readonly settings: {
      from: string;
      host: string;
      port: number;
      secure: boolean;
      username: string;
      password: string;
    },
  ) {}

  async send(message: Message): Promise<void> {
    const { host, port, secure, username, password, from } = this.settings;
    try {
      const transport = nodemailer.createTransport({
        host,
        port,
        secure,
        requireTLS: !secure,
        auth: { user: username, pass: password },
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 10000,
      });
      const result = await transport.sendMail({
        from,
        ...message,
        ...withAttachments(
          inlineImagesFor(message.html).map((image) => ({
            filename: image.filename,
            content: image.content,
            contentType: image.contentType,
            cid: image.cid,
          })),
        ),
      });
      if (!result.accepted.length) throw new Error('Recipient rejected');
    } catch {
      throw new Error('SMTP email delivery failed');
    }
  }
}

export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);
  constructor(
    _config: ConfigService<AppConfig, true>,
    private readonly authSettings: AuthEmailSettingsService,
    private readonly newsletterSettings: NewsletterEmailSettingsService,
  ) {}

  async send(message: Message): Promise<void> {
    const send = await this.prepare();
    return send(message);
  }

  async prepare(tx?: Prisma.TransactionClient): Promise<PreparedMessageSender> {
    let settings: Awaited<
      ReturnType<NewsletterEmailSettingsService['resolve']>
    >;
    try {
      settings = await this.newsletterSettings.resolve(tx);
    } catch (error) {
      if (error instanceof ServiceUnavailableException)
        throw new MessageConfigurationError(error.message);
      throw error;
    }
    const provider =
      settings.provider === MessageProvider.Smtp
        ? new SmtpProvider(settings)
        : settings.provider === MessageProvider.SendGrid
          ? new SendGridProvider(settings.apiKey, settings.from)
          : new ResendProvider(settings.apiKey, settings.from);
    return (message) => provider.send(message);
  }

  async sendAuth(message: Message): Promise<void> {
    const settings = await this.authSettings.resolve();
    try {
      const provider =
        settings.provider === 'smtp'
          ? new SmtpProvider(settings)
          : new ResendProvider(settings.apiKey, settings.from);
      await provider.send(message);
    } catch {
      const message =
        settings.provider === 'smtp'
          ? 'SMTP authentication email delivery failed'
          : 'Resend authentication email delivery failed';
      this.logger.error(message);
      throw new Error(message);
    }
  }
}
