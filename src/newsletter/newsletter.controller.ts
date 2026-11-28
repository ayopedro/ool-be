import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import { NewsletterService } from './newsletter.service';
import {
  NewsletterTokenDto,
  SendNewsletterDto,
  SubscribeDto,
} from './newsletter.dto';

@Controller('newsletter')
export class NewsletterController {
  constructor(
    @Inject(NewsletterService) private readonly newsletter: NewsletterService,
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
  @HttpCode(200)
  @Scopes('newsletter:send')
  send(@Req() request: RequestWithUser, @Body() dto: SendNewsletterDto) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.newsletter.send(dto);
  }
}
