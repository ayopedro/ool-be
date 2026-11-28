import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { campaignStatus } from '../common/swagger-models';
import { NewsletterService } from './newsletter.service';
import { NewsletterCampaignService } from './newsletter-campaign.service';
import {
  NewsletterTokenDto,
  SendNewsletterDto,
  RetryNewsletterDto,
  SubscribeDto,
} from './newsletter.dto';

@ApiTags('Newsletter')
@Controller('newsletter')
export class NewsletterController {
  constructor(
    @Inject(NewsletterService) private readonly newsletter: NewsletterService,
    @Inject(NewsletterCampaignService)
    private readonly campaigns: NewsletterCampaignService,
  ) {}

  @Post('subscribe')
  @ApiOperation({ summary: 'Request a newsletter subscription' })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429, 503)
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  subscribe(@Body() dto: SubscribeDto) {
    return this.newsletter.subscribe(dto.email);
  }

  @Post('confirm')
  @ApiOperation({ summary: 'Confirm a newsletter subscription' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 429)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  confirm(@Body() dto: NewsletterTokenDto) {
    return this.newsletter.confirm(dto.token);
  }

  @Post('unsubscribe')
  @ApiOperation({ summary: 'Unsubscribe from the newsletter' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 429, 503)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  unsubscribe(@Body() dto: NewsletterTokenDto) {
    return this.newsletter.unsubscribe(dto.token);
  }

  @Post('send')
  @ApiOperation({
    summary: 'Start a newsletter campaign',
    description: 'Requires the admin role.',
  })
  @ApiEnvelope(202, {
    type: 'object',
    required: ['campaignId'],
    properties: { campaignId: { type: 'string', format: 'uuid' } },
  })
  @ApiErrors(400, 404, 409, 502, 503)
  @HttpCode(202)
  @Scopes('newsletter:send')
  send(@Req() request: RequestWithUser, @Body() dto: SendNewsletterDto) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.campaigns.create(dto);
  }

  @Get('campaigns/:id')
  @ApiEnvelope(200, campaignStatus)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Get newsletter campaign status',
    description: 'Requires the admin role.',
  })
  @Scopes('newsletter:send')
  campaign(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.campaigns.status(id);
  }

  @Post('campaigns/:id/retry')
  @ApiOperation({
    summary: 'Retry uncertain newsletter deliveries',
    description: 'Requires the admin role.',
  })
  @ApiEnvelope(202, {
    type: 'object',
    required: ['retried'],
    properties: { retried: { type: 'integer', minimum: 0 } },
  })
  @ApiErrors(400, 404, 409)
  @HttpCode(202)
  @Scopes('newsletter:send')
  retry(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RetryNewsletterDto,
  ) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.campaigns.retry(id, dto);
  }

  @Post('campaigns/:id/cancel')
  @ApiOperation({
    summary: 'Irreversibly cancel remaining newsletter deliveries',
    description:
      'Requires the admin role and either newsletter:send or email-settings:manage. Unknown outcomes are retained and cannot be retried.',
  })
  @ApiEnvelope(200, {
    type: 'object',
    required: ['cancelled'],
    properties: { cancelled: { type: 'boolean' } },
  })
  @ApiErrors(400, 404, 409)
  @HttpCode(200)
  @Scopes('newsletter:send', 'email-settings:manage')
  cancel(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.campaigns.cancel(id);
  }
}
