import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import { MessageProvider } from './message-provider.enum';
import type { Prisma } from '../generated/prisma/client';
import { NewsletterEmailSettingsService } from './newsletter-email-settings.service';
import nodemailer from 'nodemailer';
import { inlineImagesFor } from './email-templates';
import { SesProvider } from './ses-provider';
import type { EmailSuppressionService } from './email-suppression.service';

export interface Message {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Files to attach, such as a calendar invite (.ics). */
  attachments?: { filename: string; content: Buffer; contentType: string }[];
  /** Extra headers, such as List-Unsubscribe. */
  headers?: Record<string, string>;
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
          ...(message.headers ? { headers: message.headers } : {}),
          content: [
            { type: 'text/plain', value: message.text },
            ...(message.html
              ? [{ type: 'text/html', value: message.html }]
              : []),
          ],
          ...withAttachments([
            ...inlineImagesFor(message.html).map((image) => ({
              content: image.content.toString('base64'),
              filename: image.filename,
              type: image.contentType,
              disposition: 'inline',
              content_id: image.cid,
            })),
            ...(message.attachments ?? []).map((file) => ({
              content: file.content.toString('base64'),
              filename: file.filename,
              type: file.contentType,
              disposition: 'attachment',
            })),
          ]),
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
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
        ...(message.headers ? { headers: message.headers } : {}),
        ...withAttachments([
          ...inlineImagesFor(message.html).map((image) => ({
            content: image.content.toString('base64'),
            filename: image.filename,
            content_id: image.cid,
          })),
          ...(message.attachments ?? []).map((file) => ({
            content: file.content.toString('base64'),
            filename: file.filename,
            content_type: file.contentType,
          })),
        ]),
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
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: message.headers,
        ...withAttachments([
          ...inlineImagesFor(message.html).map((image) => ({
            filename: image.filename,
            content: image.content,
            contentType: image.contentType,
            cid: image.cid,
          })),
          ...(message.attachments ?? []).map((file) => ({
            filename: file.filename,
            content: file.content,
            contentType: file.contentType,
          })),
        ]),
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
    private readonly suppressions?: EmailSuppressionService,
  ) {}

  /** True when SES told us not to mail this address (logged, then the send is skipped). */
  private async suppressed(to: string, kind: 'general' | 'auth') {
    if (!this.suppressions || !(await this.suppressions.blocks(to, kind)))
      return false;
    this.logger.warn(
      'Skipped an email to an address that bounced or complained',
    );
    return true;
  }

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
        : settings.provider === MessageProvider.Ses
          ? new SesProvider(settings)
          : settings.provider === MessageProvider.SendGrid
            ? new SendGridProvider(settings.apiKey, settings.from)
            : new ResendProvider(settings.apiKey, settings.from);
    return async (message) => {
      if (await this.suppressed(message.to, 'general')) return;
      await provider.send(message);
    };
  }

  async sendAuth(message: Message): Promise<void> {
    const settings = await this.authSettings.resolve();
    if (await this.suppressed(message.to, 'auth')) return;
    const names = { smtp: 'SMTP', ses: 'Amazon SES', resend: 'Resend' };
    try {
      const provider =
        settings.provider === 'smtp'
          ? new SmtpProvider(settings)
          : settings.provider === 'ses'
            ? new SesProvider(settings)
            : new ResendProvider(settings.apiKey, settings.from);
      await provider.send(message);
    } catch {
      const message = `${names[settings.provider]} authentication email delivery failed`;
      this.logger.error(message);
      throw new Error(message);
    }
  }
}
