import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import type { AppConfig } from '../config/configuration';
import type { SmtpConfiguration } from '../config/validation/messaging';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import { MessageProvider } from './message-provider.enum';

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

export class MessageConfigurationError extends Error {}

class SmtpRecipientRejectedError extends Error {}

function smtpFailureCategory(error: unknown): string {
  if (error instanceof SmtpRecipientRejectedError) return 'sender/recipient';
  const code =
    error && typeof error === 'object' && 'code' in error
      ? error.code
      : undefined;
  switch (code) {
    case 'EAUTH':
    case 'ENOAUTH':
    case 'EOAUTH2':
      return 'authentication';
    case 'ETLS':
    case 'EREQUIRETLS':
      return 'TLS';
    case 'ETIMEDOUT':
      return 'timeout';
    case 'ECONNECTION':
    case 'ESOCKET':
    case 'EDNS':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'connection';
    case 'EENVELOPE':
      return 'sender/recipient';
    case 'EMESSAGE':
      return 'message delivery';
    default:
      return 'unknown';
  }
}

function smtpTransport(settings: SmtpConfiguration) {
  return createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    requireTLS: !settings.secure,
    auth: { user: settings.user, pass: settings.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });
}

class MailtrapProvider implements MessageSender {
  constructor(
    private readonly settings: SmtpConfiguration | null,
    private readonly from: string,
  ) {}

  async send(message: Message): Promise<void> {
    const send = await this.prepare();
    return send(message);
  }

  async prepare(): Promise<PreparedMessageSender> {
    if (!this.settings) {
      throw new MessageConfigurationError(
        'Mailtrap SMTP settings are required for non-auth email',
      );
    }
    const transport = smtpTransport(this.settings);
    try {
      if (!(await transport.verify()))
        throw new Error('SMTP verification failed');
    } catch {
      throw new MessageConfigurationError(
        'Mailtrap SMTP connection verification failed',
      );
    }
    return async (message) => {
      try {
        const result = await transport.sendMail({
          from: this.from,
          ...message,
        });
        if (!result.accepted?.length || result.rejected?.length) {
          throw new Error('SMTP recipient was not accepted');
        }
      } catch {
        throw new Error('Mailtrap SMTP email delivery failed');
      }
    };
  }
}

class SendGridProvider implements MessageSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: Message): Promise<void> {
    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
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
          ...(message.html ? [{ type: 'text/html', value: message.html }] : []),
        ],
      }),
      signal: AbortSignal.timeout(10_000),
    });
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
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ from: this.from, ...message }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(`Resend returned HTTP ${response.status}`);
  }
}

export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);
  private readonly provider: MessageSender;
  private readonly messaging: AppConfig['messaging'];

  constructor(
    config: ConfigService<AppConfig, true>,
    private readonly authSettings: AuthEmailSettingsService,
  ) {
    const messaging = config.get('messaging', { infer: true });
    this.messaging = messaging;
    if (messaging.provider === MessageProvider.Mailtrap) {
      this.provider = new MailtrapProvider(
        messaging.mailtrapSmtp,
        messaging.from,
      );
    } else if (messaging.provider === MessageProvider.SendGrid) {
      this.provider = new SendGridProvider(messaging.apiKey, messaging.from);
    } else {
      this.provider = new ResendProvider(messaging.apiKey, messaging.from);
    }
  }

  async send(message: Message): Promise<void> {
    const send = await this.prepare();
    return send(message);
  }

  async prepare(): Promise<PreparedMessageSender> {
    this.validateApiConfiguration();
    if (this.provider instanceof MailtrapProvider)
      return this.provider.prepare();
    return (message) => this.provider.send(message);
  }

  validateApiConfiguration(): void {
    const { provider } = this.messaging;
    if (provider === MessageProvider.Mailtrap) {
      if (!this.messaging.mailtrapSmtp) {
        throw new MessageConfigurationError(
          'Mailtrap SMTP settings are required for non-auth email',
        );
      }
      return;
    }
    const { apiKey } = this.messaging;
    if (!apiKey) {
      const name =
        provider === MessageProvider.SendGrid
          ? 'SENDGRID_API_KEY'
          : 'RESEND_API_KEY';
      throw new MessageConfigurationError(
        `${name} is required for non-auth email`,
      );
    }
  }

  async sendAuth(message: Message): Promise<void> {
    let settings: Awaited<ReturnType<AuthEmailSettingsService['resolve']>>;
    try {
      settings = await this.authSettings.resolve();
    } catch {
      throw new Error('SMTP authentication email settings unavailable');
    }
    try {
      const smtp = smtpTransport(settings);
      const result = await smtp.sendMail({
        from: settings.from,
        ...message,
      });
      if (!result.accepted?.length || result.rejected?.length) {
        throw new SmtpRecipientRejectedError();
      }
    } catch (error) {
      this.logger.error(
        `SMTP authentication email failure category: ${smtpFailureCategory(error)}`,
      );
      throw new Error('SMTP authentication email delivery failed');
    }
  }
}
