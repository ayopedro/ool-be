import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import { MessagingService } from '../messaging/messaging.service';
import { NewsletterController } from './newsletter.controller';
import { NEWSLETTER_QUEUE, NewsletterProcessor } from './newsletter.processor';
import { NewsletterService } from './newsletter.service';
import { NewsletterContentService } from './newsletter-content.service';
import { NewsletterCampaignService } from './newsletter-campaign.service';

@Module({
  imports: [BullModule.registerQueue({ name: NEWSLETTER_QUEUE })],
  controllers: [NewsletterController],
  providers: [
    {
      provide: NewsletterContentService,
      useFactory: (config: ConfigService<AppConfig, true>) =>
        new NewsletterContentService(config),
      inject: [ConfigService],
    },
    {
      provide: NewsletterService,
      useFactory: (
        prisma: PrismaService,
        messaging: MessagingService,
        config: ConfigService<AppConfig, true>,
        queue: Queue,
      ) => new NewsletterService(prisma, messaging, config, queue),
      inject: [
        PrismaService,
        MessagingService,
        ConfigService,
        getQueueToken(NEWSLETTER_QUEUE),
      ],
    },
    {
      provide: NewsletterCampaignService,
      useFactory: (
        prisma: PrismaService,
        messaging: MessagingService,
        newsletter: NewsletterService,
        content: NewsletterContentService,
      ) =>
        new NewsletterCampaignService(prisma, messaging, newsletter, content),
      inject: [
        PrismaService,
        MessagingService,
        NewsletterService,
        NewsletterContentService,
      ],
    },
    NewsletterProcessor,
  ],
})
export class NewsletterModule {}
