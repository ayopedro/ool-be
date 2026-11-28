import { Queue } from 'bullmq';

export class MessageQueueService {
  constructor(private readonly queue: Queue) {}

  async queueCode(challengeId: string): Promise<void> {
    await this.queue.add(
      'send-code',
      { challengeId },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true,
        removeOnFail: 100,
      },
    );
  }
}
