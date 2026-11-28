import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { MessageProvider } from './message-provider.enum';

interface Message {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

interface MessageSender {
  send(message: Message): Promise<void>;
}

class MailtrapProvider implements MessageSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly sandboxId: string,
  ) {}

  async send(message: Message): Promise<void> {
    const response = await fetch(
      `https://sandbox.api.mailtrap.io/api/send/${this.sandboxId}`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: { email: this.from },
          to: [{ email: message.to }],
          subject: message.subject,
          text: message.text,
          ...(message.html && { html: message.html }),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok)
      throw new Error(`Mailtrap returned HTTP ${response.status}`);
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
  private readonly provider: MessageSender;

  constructor(config: ConfigService<AppConfig, true>) {
    const messaging = config.get('messaging', { infer: true });
    if (messaging.provider === MessageProvider.Mailtrap) {
      this.provider = new MailtrapProvider(
        messaging.apiKey,
        messaging.from,
        messaging.sandboxId,
      );
    } else if (messaging.provider === MessageProvider.SendGrid) {
      this.provider = new SendGridProvider(messaging.apiKey, messaging.from);
    } else {
      this.provider = new ResendProvider(messaging.apiKey, messaging.from);
    }
  }

  send(message: Message): Promise<void> {
    return this.provider.send(message);
  }
}
