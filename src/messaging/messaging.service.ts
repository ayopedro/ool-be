import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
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
    this.messaging = config.get('messaging', { infer: true });
    const { provider, apiKey, from } = this.messaging;
    this.provider =
      provider === MessageProvider.SendGrid
        ? new SendGridProvider(apiKey, from)
        : new ResendProvider(apiKey, from);
  }

  async send(message: Message): Promise<void> {
    const send = await this.prepare();
    return send(message);
  }

  async prepare(): Promise<PreparedMessageSender> {
    this.validateApiConfiguration();
    return (message) => this.provider.send(message);
  }

  validateApiConfiguration(): void {
    const { provider, apiKey } = this.messaging;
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
    const settings = await this.authSettings.resolve();
    try {
      await new ResendProvider(settings.apiKey, settings.from).send(message);
    } catch {
      this.logger.error('Resend authentication email delivery failed');
      throw new Error('Resend authentication email delivery failed');
    }
  }
}
