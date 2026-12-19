import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import { MessagingService } from '../messaging/messaging.service';
import { newsletterConfirmationEmailHtml } from '../messaging/email-templates';

const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;

export class NewsletterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly queue: Queue,
  ) {}

  private link(path: string, token: string): string {
    const raw = this.config.get('newsletter.frontendUrl', { infer: true });
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new ServiceUnavailableException(
        'Newsletter frontend URL is not configured',
      );
    }
    if (
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      (url.protocol !== 'https:' &&
        !(
          url.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        ))
    ) {
      throw new ServiceUnavailableException(
        'Newsletter frontend URL is invalid',
      );
    }
    const link = new URL(path, url.origin);
    link.searchParams.set('token', token);
    return link.toString();
  }

  async subscribe(email: string): Promise<void> {
    this.link('/newsletter/confirm', 'test');
    this.unsubscribeToken('test', 'test');
    await this.queue.add(
      'confirm',
      { email: email.trim().toLowerCase() },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  async sendConfirmation(email: string): Promise<void> {
    const token = randomBytes(32).toString('hex');
    const hash = createHash('sha256').update(token).digest('hex');
    const id = randomUUID();
    const shouldSend = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "newsletter_subscribers" ("id", "email", "updatedAt")
        VALUES (${id}, ${email}, NOW()) ON CONFLICT ("email") DO NOTHING
      `;
      await tx.$queryRaw`SELECT "id" FROM "newsletter_subscribers" WHERE "email" = ${email} FOR UPDATE`;
      const subscriber = await tx.newsletterSubscriber.findUniqueOrThrow({
        where: { email },
      });
      if (subscriber.confirmedAt) return false;
      await tx.newsletterSubscriber.update({
        where: { id: subscriber.id },
        data: {
          confirmationHash: hash,
          confirmationExpiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS),
        },
      });
      return true;
    });
    if (!shouldSend) return;
    const link = this.link('/newsletter/confirm', token);
    await this.messaging.send({
      to: email,
      subject: 'Confirm your newsletter subscription',
      text: `Confirm your newsletter subscription: ${link}\n\nThis link works for 24 hours. Didn’t sign up? Ignore this email.`,
      html: newsletterConfirmationEmailHtml(link),
    });
  }

  async confirm(token: string): Promise<void> {
    const hash = createHash('sha256').update(token).digest('hex');
    const result = await this.prisma.newsletterSubscriber.updateMany({
      where: {
        confirmationHash: hash,
        confirmationExpiresAt: { gt: new Date() },
        confirmedAt: null,
      },
      data: {
        confirmedAt: new Date(),
        confirmationHash: null,
        confirmationExpiresAt: null,
        unsubscribeNonce: randomBytes(32).toString('hex'),
      },
    });
    if (!result.count)
      throw new BadRequestException('Invalid or expired confirmation token');
  }

  private unsubscribeToken(id: string, nonce: string): string {
    const secret = this.config.get('newsletter.tokenSecret', { infer: true });
    if (secret.length < 32) {
      throw new ServiceUnavailableException(
        'Newsletter token secret is not configured',
      );
    }
    const signature = createHmac('sha256', secret)
      .update(`newsletter-unsubscribe:${id}:${nonce}`)
      .digest('hex');
    return `${id}.${signature}`;
  }

  campaignLink(id: string, nonce: string): string {
    return this.link(
      '/newsletter/unsubscribe',
      this.unsubscribeToken(id, nonce),
    );
  }

  validateCampaignConfiguration(): void {
    this.campaignLink('test', 'test');
  }

  async unsubscribe(token: string): Promise<void> {
    const parts = token.split('.');
    if (
      parts.length !== 2 ||
      !/^[0-9a-f-]{36}$/.test(parts[0]) ||
      !/^[0-9a-f]{64}$/.test(parts[1])
    ) {
      throw new BadRequestException('Invalid unsubscribe token');
    }
    const subscriber = await this.prisma.newsletterSubscriber.findUnique({
      where: { id: parts[0] },
    });
    if (!subscriber?.unsubscribeNonce)
      throw new BadRequestException('Invalid unsubscribe token');
    const expected = this.unsubscribeToken(
      subscriber.id,
      subscriber.unsubscribeNonce,
    );
    if (!timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
      throw new BadRequestException('Invalid unsubscribe token');
    }
    const result = await this.prisma.newsletterSubscriber.updateMany({
      where: {
        id: subscriber.id,
        unsubscribeNonce: subscriber.unsubscribeNonce,
      },
      data: {
        confirmedAt: null,
        confirmationHash: null,
        confirmationExpiresAt: null,
      },
    });
    if (!result.count)
      throw new BadRequestException('Invalid unsubscribe token');
  }
}
