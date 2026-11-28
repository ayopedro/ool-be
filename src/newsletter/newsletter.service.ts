import {
  BadRequestException,
  Logger,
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
import { NewsletterContentService } from './newsletter-content.service';
import type { SendNewsletterDto } from './newsletter.dto';

const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;

export class NewsletterService {
  private readonly logger = new Logger(NewsletterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly queue: Queue,
    private readonly content: NewsletterContentService,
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
    await this.messaging.send({
      to: email,
      subject: 'Confirm your newsletter subscription',
      text: `Confirm your newsletter subscription within 24 hours: ${this.link('/newsletter/confirm', token)}\n\nIf you did not request this, ignore this email.`,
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

  async send(
    dto: SendNewsletterDto,
  ): Promise<{ sent: number; failed: number }> {
    this.link('/newsletter/unsubscribe', 'test');
    this.unsubscribeToken('test', 'test');
    const content = await this.content.load(dto);
    let sent = 0;
    let failed = 0;
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.prisma.newsletterSubscriber.findMany({
        where: {
          confirmedAt: { not: null },
          ...(cursor && { id: { gt: cursor } }),
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 100,
      });
      if (!batch.length) break;
      for (const { id } of batch) {
        try {
          const delivered = await this.prisma.$transaction(
            async (tx) => {
              await tx.$queryRaw`SELECT "id" FROM "newsletter_subscribers" WHERE "id" = ${id} FOR UPDATE`;
              const subscriber = await tx.newsletterSubscriber.findUnique({
                where: { id },
              });
              if (!subscriber?.confirmedAt || !subscriber.unsubscribeNonce)
                return false;
              const link = this.link(
                '/newsletter/unsubscribe',
                this.unsubscribeToken(id, subscriber.unsubscribeNonce),
              );
              await this.messaging.send({
                to: subscriber.email,
                subject: content.subject,
                text: `${content.text}\n\nUnsubscribe: ${link}`,
                html: `${content.html}\n<p><a href="${link.replace(/&/g, '&amp;')}">Unsubscribe</a></p>`,
              });
              return true;
            },
            { timeout: 15000 },
          );
          if (delivered) sent++;
        } catch {
          failed++;
          this.logger.error('Newsletter delivery failed for a subscriber');
        }
      }
      cursor = batch[batch.length - 1].id;
    }
    return { sent, failed };
  }
}
