import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  effectiveScopes,
  type RequestWithUser,
} from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import {
  CreateAnnouncementDto,
  CreateEventRequestDto,
  UpdateAnnouncementDto,
  UpdateEventDto,
} from './content.dto';
import { ContentService } from './content.service';

export function requireAdmin(request: RequestWithUser) {
  if (request.user.role.name !== 'admin') throw new ForbiddenException();
}

@Controller()
export class ContentController {
  constructor(
    @Inject(ContentService) private readonly content: ContentService,
  ) {}

  @Get('events')
  @ApiTags('Events')
  @ApiOperation({ summary: 'List events' })
  @IsPublic()
  events() {
    return this.content.events();
  }

  @Get('events/:id')
  @ApiTags('Events')
  @ApiOperation({ summary: 'Get an event' })
  @IsPublic()
  event(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.event(id);
  }

  @Post('events')
  @ApiTags('Events')
  @ApiOperation({
    summary: 'Create an event',
    description:
      'Requires the admin role. Creating an announcement also requires announcements:write.',
  })
  @Scopes('events:write')
  createEvent(@Req() req: RequestWithUser, @Body() dto: CreateEventRequestDto) {
    requireAdmin(req);
    if (
      dto.createAnnouncement &&
      !effectiveScopes(req.user).some((s) => s.name === 'announcements:write')
    ) {
      throw new ForbiddenException();
    }
    return this.content.createEvent(dto);
  }

  @Patch('events/:id')
  @ApiTags('Events')
  @ApiOperation({
    summary: 'Update an event',
    description: 'Requires the admin role.',
  })
  @Scopes('events:write')
  updateEvent(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEventDto,
  ) {
    requireAdmin(req);
    return this.content.updateEvent(id, dto);
  }

  @Get('announcements')
  @ApiTags('Announcements')
  @ApiOperation({ summary: 'List published announcements' })
  @IsPublic()
  announcements() {
    return this.content.announcements();
  }

  @Get('announcements/drafts')
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'List announcement drafts',
    description: 'Requires the admin role.',
  })
  @Scopes('announcements:write')
  drafts(@Req() req: RequestWithUser) {
    requireAdmin(req);
    return this.content.drafts();
  }

  @Post('announcements')
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Create an announcement draft',
    description: 'Requires the admin role.',
  })
  @Scopes('announcements:write')
  createAnnouncement(
    @Req() req: RequestWithUser,
    @Body() dto: CreateAnnouncementDto,
  ) {
    requireAdmin(req);
    return this.content.createAnnouncement(dto);
  }

  @Patch('announcements/:id')
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Update an announcement draft',
    description: 'Requires the admin role.',
  })
  @Scopes('announcements:write')
  updateAnnouncement(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    requireAdmin(req);
    return this.content.updateAnnouncement(id, dto);
  }

  @Post('announcements/:id/publish')
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Publish an announcement',
    description: 'Requires the admin role.',
  })
  @Scopes('announcements:write')
  publish(@Req() req: RequestWithUser, @Param('id', ParseUUIDPipe) id: string) {
    requireAdmin(req);
    return this.content.publish(id);
  }
}
