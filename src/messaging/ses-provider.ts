import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import nodemailer from 'nodemailer';
import { inlineImagesFor } from './email-templates';
import type { Message } from './messaging.service';

export type SesCredentials = {
  from: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/** The whole message as MIME, with inline images and attachments, as SES's raw send takes it. */
export async function rawMessage(from: string, message: Message) {
  const composer = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });
  const files = [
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
  ];
  const info = await composer.sendMail({
    from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    headers: message.headers,
    ...(files.length ? { attachments: files } : {}),
  });
  return info.message as Buffer;
}

/** Sends through Amazon SES's HTTPS API (not SMTP), so it works where SMTP ports are blocked. */
export class SesProvider {
  private readonly client: SESv2Client;

  constructor(private readonly settings: SesCredentials) {
    this.client = new SESv2Client({
      region: settings.region,
      credentials: {
        accessKeyId: settings.accessKeyId,
        secretAccessKey: settings.secretAccessKey,
      },
      maxAttempts: 2,
    });
  }

  async send(message: Message): Promise<void> {
    const data = await rawMessage(this.settings.from, message);
    try {
      await this.client.send(
        new SendEmailCommand({
          Destination: { ToAddresses: [message.to] },
          Content: { Raw: { Data: data } },
        }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      // The name (such as MessageRejected or AccessDenied) says what to fix; never the credentials.
      throw new Error(`Amazon SES rejected the email (${name})`);
    }
  }
}
