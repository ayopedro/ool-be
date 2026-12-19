import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Logger,
  Post,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsPublic } from '../common/decorators/is-public.decorator';
import type { AppConfig } from '../config/configuration';
import { EmailSuppressionService } from './email-suppression.service';
import { suppressionFrom } from './ses-notification';
import { isSnsUrl, parseSnsMessage, verifySnsMessage } from './sns-message';

/**
 * Where Amazon SNS delivers SES bounce and complaint notifications. Only signed messages from the
 * topics in SES_NOTIFICATION_TOPIC_ARNS count; anything else is refused.
 */
@ApiExcludeController()
@Controller('webhooks/ses')
export class SesNotificationsController {
  private readonly logger = new Logger(SesNotificationsController.name);

  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly suppressions: EmailSuppressionService,
  ) {}

  @Post()
  @IsPublic()
  @HttpCode(200)
  async receive(@Body() body: unknown) {
    const message = parseSnsMessage(body);
    if (!message) throw new BadRequestException('Not an SNS message');
    const topics = this.config.get('messaging', {
      infer: true,
    }).sesNotificationTopicArns;
    if (!topics.includes(message.TopicArn))
      throw new ForbiddenException('Unknown SNS topic');
    if (!(await verifySnsMessage(message)))
      throw new ForbiddenException('SNS signature did not verify');

    if (message.Type === 'SubscriptionConfirmation') {
      if (!isSnsUrl(message.SubscribeURL))
        throw new BadRequestException('Unexpected subscribe URL');
      const response = await fetch(message.SubscribeURL!, {
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok)
        throw new BadRequestException('Could not confirm the subscription');
      this.logger.log(`Subscribed to ${message.TopicArn}`);
      return { confirmed: true };
    }
    if (message.Type === 'Notification') {
      const update = suppressionFrom(message.Message);
      if (update) {
        await this.suppressions.record(update);
        this.logger.warn(
          `Stopped mail to ${update.emails.length} address(es) after a ${update.reason.toLowerCase()}`,
        );
      }
    }
    return { received: true };
  }
}
