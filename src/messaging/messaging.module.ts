import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import type { AppConfig } from '../config/configuration';
import { AUTH_EMAIL_QUEUE, AuthEmailProcessor } from './auth-email.processor';
import { MessagingService } from './messaging.service';
import { MessageQueueService } from './message-queue.service';
import { AuthTokenStore } from '../auth/auth-token.store';

@Global()
@Module({
  imports: [BullModule.registerQueue({ name: AUTH_EMAIL_QUEUE })],
  providers: [
    {
      provide: AuthTokenStore,
      useFactory: (config: ConfigService<AppConfig, true>) =>
        new AuthTokenStore(config),
      inject: [ConfigService],
    },
    {
      provide: MessagingService,
      useFactory: (config: ConfigService<AppConfig, true>) =>
        new MessagingService(config),
      inject: [ConfigService],
    },
    {
      provide: MessageQueueService,
      useFactory: (queue: Queue) => new MessageQueueService(queue),
      inject: [getQueueToken(AUTH_EMAIL_QUEUE)],
    },
    AuthEmailProcessor,
  ],
  exports: [MessageQueueService, AuthTokenStore, MessagingService],
})
export class MessagingModule {}
