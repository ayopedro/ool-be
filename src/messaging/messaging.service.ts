import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';

interface Message {
  to: string;
  subject: string;
  text: string;
}

interface MessageProvider {
  send(message: Message): Promise<void>;
}

class SendGridProvider implements MessageProvider {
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
        content: [{ type: 'text/plain', value: message.text }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(`SendGrid returned HTTP ${response.status}`);
  }
}

class ResendProvider implements MessageProvider {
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
  private readonly provider: MessageProvider;

  constructor(config: ConfigService<AppConfig, true>) {
    const { provider, apiKey, from } = config.get('messaging', { infer: true });
    this.provider =
      provider === 'sendgrid'
        ? new SendGridProvider(apiKey, from)
        : new ResendProvider(apiKey, from);
  }

  send(message: Message): Promise<void> {
    return this.provider.send(message);
  }
}
