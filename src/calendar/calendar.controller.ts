import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiErrors } from '../common/swagger-responses';
import { CalendarQueryDto } from './calendar.dto';
import { CalendarService } from './calendar.service';

function sendCalendar(response: Response, body: string, cache: string) {
  response.set({
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="oasis-of-life.ics"',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cache,
  });
  response.send(body);
}

@ApiTags('Calendar')
@Controller('calendar')
export class CalendarController {
  constructor(
    @Inject(CalendarService) private readonly calendar: CalendarService,
  ) {}

  @Get()
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The church calendar between two dates',
    description:
      'Everyone sees church-wide and shared events. Signed-in members also see their departments’, groups’ and fellowships’ meetings and shared celebrations.',
  })
  @ApiErrors(400)
  items(@Query() query: CalendarQueryDto, @Req() request: RequestWithUser) {
    return this.calendar.items(query.from, query.to, request.user?.id);
  }

  @Get('church.ics')
  @IsPublic()
  @ApiOperation({
    summary: 'Subscribe to the public church calendar (iCalendar)',
  })
  async publicFeed(@Res() response: Response) {
    sendCalendar(
      response,
      await this.calendar.publicFeed(),
      'public, max-age=900',
    );
  }

  @Get('feed')
  @ApiBearerAuth('access-token')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Your private calendar subscription token',
    description: 'Use it as calendar/feed/{token}.ics. Keep it private.',
  })
  @ApiErrors(401, 403)
  feedToken(@Req() request: RequestWithUser) {
    return this.calendar.feedToken(request.user.id);
  }

  @Post('feed/reset')
  @HttpCode(200)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Replace your private calendar link',
    description: 'The old link stops working.',
  })
  @ApiErrors(401, 403)
  resetFeed(@Req() request: RequestWithUser) {
    return this.calendar.resetFeed(request.user.id);
  }

  @Get('feed/:file')
  @IsPublic()
  @ApiOperation({ summary: 'A member’s private calendar feed (iCalendar)' })
  @ApiErrors(404)
  async personalFeed(@Param('file') file: string, @Res() response: Response) {
    const token = /^([A-Za-z0-9_-]{20,64})\.ics$/.exec(file)?.[1];
    if (!token) throw new NotFoundException('Calendar not found');
    sendCalendar(
      response,
      await this.calendar.personalFeed(token),
      'private, max-age=900',
    );
  }
}
