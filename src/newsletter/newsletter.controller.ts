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
import { ThrottlerGuard } from '@nestjs/throttler';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import { NewsletterService } from './newsletter.service';
import { NewsletterCampaignService } from './newsletter-campaign.service';
import {
  NewsletterTokenDto,
  SendNewsletterDto,
  RetryNewsletterDto,
  SubscribeDto,
} from './newsletter.dto';

@Controller('newsletter')
export class NewsletterController {
  constructor(
    @Inject(NewsletterService) private readonly newsletter: NewsletterService,
    @Inject(NewsletterCampaignService)
    private readonly campaigns: NewsletterCampaignService,
  ) {}

  @Post('subscribe')
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  subscribe(@Body() dto: SubscribeDto) {
    return this.newsletter.subscribe(dto.email);
  }

  @Post('confirm')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  confirm(@Body() dto: NewsletterTokenDto) {
    return this.newsletter.confirm(dto.token);
  }

  @Post('unsubscribe')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  unsubscribe(@Body() dto: NewsletterTokenDto) {
    return this.newsletter.unsubscribe(dto.token);
  }

  @Post('send')
  @HttpCode(202)
  @Scopes('newsletter:send')
  send(@Req() request: RequestWithUser, @Body() dto: SendNewsletterDto) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.campaigns.create(dto);
  }

  @Get('campaigns/:id')
  @Scopes('newsletter:send')
  campaign(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.campaigns.status(id);
  }

  @Post('campaigns/:id/retry')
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
}
