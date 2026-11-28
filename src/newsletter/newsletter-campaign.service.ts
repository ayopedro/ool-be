import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import {
  MessageConfigurationError,
  MessagingService,
  type PreparedMessageSender,
} from '../messaging/messaging.service';
import { NewsletterContentService } from './newsletter-content.service';
import type { RetryNewsletterDto, SendNewsletterDto } from './newsletter.dto';
import { NewsletterService } from './newsletter.service';

const STALE_ATTEMPT_MS = 60_000;

export class NewsletterCampaignService {
  private readonly logger = new Logger(NewsletterCampaignService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly newsletter: NewsletterService,
    private readonly content: NewsletterContentService,
  ) {}

  private sameCampaign(
    campaign: { documentId: string; revision: string },
    dto: SendNewsletterDto,
  ): void {
    if (
      campaign.documentId !== dto.documentId ||
      campaign.revision !== dto.revision
    ) {
      throw new ConflictException(
        'Request ID belongs to another newsletter campaign',
      );
    }
  }

  async create(dto: SendNewsletterDto): Promise<{ campaignId: string }> {
    const existing = await this.prisma.newsletterCampaign.findUnique({
      where: { id: dto.requestId },
    });
    if (existing) {
      this.sameCampaign(existing, dto);
      return { campaignId: existing.id };
    }
    this.newsletter.validateCampaignConfiguration();
    await this.messaging.prepare();
    const content = await this.content.load(dto);
    await this.prisma.$transaction(
      async (tx) => {
        const inserted = await tx.$executeRaw`
        INSERT INTO "newsletter_campaigns" ("id", "documentId", "revision", "subject", "text", "html")
        VALUES (${dto.requestId}, ${dto.documentId}, ${dto.revision}, ${content.subject}, ${content.text}, ${content.html})
        ON CONFLICT ("id") DO NOTHING
      `;
        if (inserted) {
          await tx.$executeRaw`
          INSERT INTO "newsletter_deliveries" ("id", "campaignId", "subscriberId", "consentNonce", "updatedAt")
          SELECT ${dto.requestId} || ':' || "id", ${dto.requestId}, "id", "unsubscribeNonce", NOW()
          FROM "newsletter_subscribers"
          WHERE "confirmedAt" IS NOT NULL AND "unsubscribeNonce" IS NOT NULL
        `;
        } else {
          const campaign = await tx.newsletterCampaign.findUniqueOrThrow({
            where: { id: dto.requestId },
          });
          this.sameCampaign(campaign, dto);
        }
      },
      { timeout: 30000 },
    );
    return { campaignId: dto.requestId };
  }

  async status(id: string) {
    const campaign = await this.prisma.newsletterCampaign.findUnique({
      where: { id },
      select: { id: true, documentId: true, revision: true },
    });
    if (!campaign) throw new NotFoundException('Newsletter campaign not found');
    const groups = await this.prisma.newsletterDelivery.groupBy({
      by: ['status'],
      where: { campaignId: id },
      _count: { _all: true },
    });
    const counts = {
      pending: 0,
      sending: 0,
      accepted: 0,
      unknown: 0,
      skipped: 0,
    };
    for (const group of groups) {
      counts[group.status.toLowerCase() as keyof typeof counts] =
        group._count._all;
    }
    return {
      ...campaign,
      status:
        counts.pending || counts.sending
          ? 'processing'
          : counts.unknown
            ? 'completed_with_unknown'
            : 'completed',
      counts,
    };
  }

  async retry(
    id: string,
    dto: RetryNewsletterDto,
  ): Promise<{ retried: number }> {
    return this.prisma.$transaction(async (tx) => {
      const campaign = await tx.newsletterCampaign.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!campaign)
        throw new NotFoundException('Newsletter campaign not found');
      const inserted = await tx.$executeRaw`
        INSERT INTO "newsletter_retries" ("id", "campaignId") VALUES (${dto.requestId}, ${id})
        ON CONFLICT ("id") DO NOTHING
      `;
      if (!inserted) {
        const retry = await tx.newsletterRetry.findUniqueOrThrow({
          where: { id: dto.requestId },
        });
        if (retry.campaignId !== id)
          throw new ConflictException(
            'Retry request ID belongs to another campaign',
          );
        return { retried: retry.count };
      }
      const result = await tx.newsletterDelivery.updateMany({
        where: { campaignId: id, status: 'UNKNOWN' },
        data: { status: 'PENDING', attemptId: null },
      });
      await tx.newsletterRetry.update({
        where: { id: dto.requestId },
        data: { count: result.count },
      });
      return { retried: result.count };
    });
  }

  @Interval(5000)
  async processPending(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.prisma.newsletterDelivery.updateMany({
        where: {
          status: 'SENDING',
          updatedAt: { lt: new Date(Date.now() - STALE_ATTEMPT_MS) },
        },
        data: { status: 'UNKNOWN', attemptId: null },
      });
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const pending = await this.prisma.newsletterDelivery.findFirst({
          where: { status: 'PENDING' },
          select: { id: true },
        });
        if (!pending) break;
        let send: PreparedMessageSender;
        try {
          send = await this.messaging.prepare();
        } catch (error) {
          if (!(error instanceof MessageConfigurationError)) throw error;
          this.logger.error(error.message);
          return;
        }
        const attemptId = randomUUID();
        const claimed = await this.prisma.$queryRaw<{ id: string }[]>`
          UPDATE "newsletter_deliveries"
          SET "status" = 'SENDING', "attemptId" = ${attemptId}, "updatedAt" = NOW()
          WHERE "id" = (
            SELECT "id" FROM "newsletter_deliveries"
            WHERE "status" = 'PENDING'
            ORDER BY "updatedAt", "id"
            FOR UPDATE SKIP LOCKED LIMIT 1
          )
          RETURNING "id"
        `;
        if (!claimed.length) break;
        if (!(await this.deliver(claimed[0].id, attemptId, send))) break;
      }
    } catch (error) {
      this.logger.error(
        'Newsletter campaign worker failed',
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.running = false;
    }
  }

  private async deliver(
    id: string,
    attemptId: string,
    send: PreparedMessageSender,
  ): Promise<boolean> {
    let configurationFailed = false;
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "newsletter_deliveries"
          WHERE "id" = ${id} AND "status" = 'SENDING' AND "attemptId" = ${attemptId} FOR UPDATE
        `;
          if (!locked.length) return;
          const delivery = await tx.newsletterDelivery.findUniqueOrThrow({
            where: { id },
            include: { campaign: true },
          });
          await tx.$queryRaw`SELECT "id" FROM "newsletter_subscribers" WHERE "id" = ${delivery.subscriberId} FOR UPDATE`;
          const subscriber = await tx.newsletterSubscriber.findUnique({
            where: { id: delivery.subscriberId },
          });
          if (
            !subscriber?.confirmedAt ||
            subscriber.unsubscribeNonce !== delivery.consentNonce
          ) {
            await tx.newsletterDelivery.update({
              where: { id },
              data: { status: 'SKIPPED', attemptId: null },
            });
            return;
          }
          try {
            const link = this.newsletter.campaignLink(
              subscriber.id,
              delivery.consentNonce,
            );
            await send({
              to: subscriber.email,
              subject: delivery.campaign.subject,
              text: `${delivery.campaign.text}\n\nUnsubscribe: ${link}`,
              html: `${delivery.campaign.html}\n<p><a href="${link.replace(/&/g, '&amp;')}">Unsubscribe</a></p>`,
            });
            await tx.newsletterDelivery.update({
              where: { id },
              data: { status: 'ACCEPTED', attemptId: null },
            });
          } catch (error) {
            if (error instanceof MessageConfigurationError) {
              configurationFailed = true;
              this.logger.error(error.message);
              await tx.newsletterDelivery.update({
                where: { id },
                data: { status: 'PENDING', attemptId: null },
              });
              return;
            }
            this.logger.error(
              'Newsletter provider outcome is unknown for a recipient',
            );
            await tx.newsletterDelivery.update({
              where: { id },
              data: { status: 'UNKNOWN', attemptId: null },
            });
          }
        },
        { timeout: 15000 },
      );
    } catch {
      this.logger.error(
        'Newsletter delivery outcome is unknown for a recipient',
      );
      await this.prisma.newsletterDelivery.updateMany({
        where: { id, status: 'SENDING', attemptId },
        data: { status: 'UNKNOWN', attemptId: null },
      });
    }
    return !configurationFailed;
  }
}
