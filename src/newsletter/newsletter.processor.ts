import { Inject, Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { NewsletterService } from './newsletter.service';

export const NEWSLETTER_QUEUE = 'newsletter-confirmation';

@Processor(NEWSLETTER_QUEUE)
export class NewsletterProcessor extends WorkerHost {
  private readonly logger = new Logger(NewsletterProcessor.name);

  constructor(
    @Inject(NewsletterService) private readonly newsletter: NewsletterService,
  ) {
    super();
  }

  async process(job: Job<{ email: string }>): Promise<void> {
    await this.newsletter.sendConfirmation(job.data.email);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined): void {
    this.logger.error(
      `Newsletter confirmation job ${job?.id ?? 'unknown'} failed`,
    );
  }
}
