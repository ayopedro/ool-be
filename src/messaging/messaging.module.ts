import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import type { AppConfig } from '../config/configuration';
import { AUTH_EMAIL_QUEUE, AuthEmailProcessor } from './auth-email.processor';
import { MessagingService } from './messaging.service';
import { MessageQueueService } from './message-queue.service';
import { AuthTokenStore } from '../auth/auth-token.store';
import { PrismaService } from '../database/prisma.service';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import { AuthEmailSettingsController } from './auth-email-settings.controller';

@Global()
@Module({
  imports: [BullModule.registerQueue({ name: AUTH_EMAIL_QUEUE })],
  controllers: [AuthEmailSettingsController],
  providers: [
    {
      provide: AuthEmailSettingsService,
      useFactory: (
        prisma: PrismaService,
        config: ConfigService<AppConfig, true>,
      ) => new AuthEmailSettingsService(prisma, config),
      inject: [PrismaService, ConfigService],
    },
    {
      provide: AuthTokenStore,
      useFactory: (config: ConfigService<AppConfig, true>) =>
        new AuthTokenStore(config),
      inject: [ConfigService],
    },
    {
      provide: MessagingService,
      useFactory: (
        config: ConfigService<AppConfig, true>,
        settings: AuthEmailSettingsService,
      ) => new MessagingService(config, settings),
      inject: [ConfigService, AuthEmailSettingsService],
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
