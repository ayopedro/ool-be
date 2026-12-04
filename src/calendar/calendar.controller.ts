import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiErrors } from '../common/swagger-responses';
import { DepartmentsService } from '../departments/departments.service';
import { GroupWallService } from '../groups/group-wall.service';
import { CalendarQueryDto } from './calendar.dto';
import { CalendarService } from './calendar.service';
import { Audit } from '../audit/audit-action.decorator';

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
    private readonly calendar: CalendarService,
    private readonly departments: DepartmentsService,
    private readonly groups: GroupWallService,
  ) {}

  @Get()
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The church calendar between two dates',
    description:
      'Everyone sees church-wide and shared events. Signed-in members also see their departments’, groups’ and fellowships’ meetings and shared celebrations. With `department` or `group`, just that team’s calendar (its events and rota) for its members, leader and admins.',
  })
  @ApiErrors(400, 401, 403, 404)
  async items(
    @Query() query: CalendarQueryDto,
    @Req() request: RequestWithUser,
  ) {
    if (!query.department && !query.group)
      return this.calendar.items(query.from, query.to, request.user?.id);
    if (query.department && query.group)
      throw new BadRequestException('Ask for one department or one group');
    if (!request.user) throw new UnauthorizedException();
    if (query.department) {
      if (
        !(await this.departments.canSeeEvents(request.user, query.department))
      )
        throw new ForbiddenException();
      return this.calendar.teamItems(
        { kind: 'department', id: query.department },
        query.from,
        query.to,
      );
    }
    const { groupId } = await this.groups.eventAccess(
      request.user,
      query.group as string,
    );
    return this.calendar.teamItems(
      { kind: 'group', id: groupId },
      query.from,
      query.to,
    );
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

  @Audit('calendar_feed_reset')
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
