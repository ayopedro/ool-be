import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import {
  MessageConfigurationError,
  type MessagingService,
} from '../messaging/messaging.service';
import type { NewsletterContentService } from './newsletter-content.service';
import { NewsletterCampaignService } from './newsletter-campaign.service';
import type { NewsletterService } from './newsletter.service';

describe('newsletter campaign configuration failures', () => {
  it('leaves a claimed delivery pending and stops processing when API configuration is missing', async () => {
    const tx = {
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'delivery' }]),
      newsletterDelivery: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          subscriberId: 'subscriber',
          consentNonce: 'nonce',
          campaign: { subject: 'News', text: 'Text', html: '<p>Text</p>' },
        }),
        update: vi.fn(),
      },
      newsletterSubscriber: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'subscriber',
          email: 'user@example.test',
          confirmedAt: new Date(),
          unsubscribeNonce: 'nonce',
        }),
      },
    };
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'delivery' }]),
      $transaction: vi.fn(async (fn) => fn(tx)),
      newsletterDelivery: {
        updateMany: vi.fn(),
        findFirst: vi.fn().mockResolvedValue({ id: 'delivery' }),
      },
    };
    const messaging = {
      prepare: vi.fn(async () => messaging.send),
      send: vi.fn().mockImplementation(() => {
        throw new MessageConfigurationError(
          'SENDGRID_API_KEY is required for non-auth email',
        );
      }),
    };
    const newsletter = {
      campaignLink: vi.fn().mockReturnValue('https://example.test/unsubscribe'),
    };
    const service = new NewsletterCampaignService(
      prisma as unknown as PrismaService,
      messaging as unknown as MessagingService,
      newsletter as unknown as NewsletterService,
      {} as NewsletterContentService,
    );
    await service.processPending();
    expect(tx.newsletterDelivery.update).toHaveBeenCalledWith({
      where: { id: 'delivery' },
      data: { status: 'PENDING', attemptId: null },
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(messaging.send).toHaveBeenCalledTimes(1);
  });

  it('does not claim pending deliveries when API configuration is missing', async () => {
    const prisma = {
      newsletterDelivery: {
        updateMany: vi.fn(),
        findFirst: vi.fn().mockResolvedValue({ id: 'delivery' }),
      },
      $queryRaw: vi.fn(),
      $transaction: vi.fn(async (fn) =>
        fn({ $executeRaw: vi.fn(), $queryRaw: vi.fn() }),
      ),
    };
    const messaging = {
      prepare: vi.fn().mockImplementation(() => {
        throw new MessageConfigurationError(
          'RESEND_API_KEY is required for non-auth email',
        );
      }),
    };
    const service = new NewsletterCampaignService(
      prisma as unknown as PrismaService,
      messaging as unknown as MessagingService,
      {} as NewsletterService,
      {} as NewsletterContentService,
    );
    await service.processPending();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.newsletterDelivery.findFirst).toHaveBeenCalledWith({
      where: { status: 'PENDING' },
      select: { id: true },
    });
  });
});
