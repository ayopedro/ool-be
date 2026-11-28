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
  @IsPublic()
  events() {
    return this.content.events();
  }

  @Get('events/:id')
  @IsPublic()
  event(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.event(id);
  }

  @Post('events')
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
  @IsPublic()
  announcements() {
    return this.content.announcements();
  }

  @Get('announcements/drafts')
  @Scopes('announcements:write')
  drafts(@Req() req: RequestWithUser) {
    requireAdmin(req);
    return this.content.drafts();
  }

  @Post('announcements')
  @Scopes('announcements:write')
  createAnnouncement(
    @Req() req: RequestWithUser,
    @Body() dto: CreateAnnouncementDto,
  ) {
    requireAdmin(req);
    return this.content.createAnnouncement(dto);
  }

  @Patch('announcements/:id')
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
  @Scopes('announcements:write')
  publish(@Req() req: RequestWithUser, @Param('id', ParseUUIDPipe) id: string) {
    requireAdmin(req);
    return this.content.publish(id);
  }
}
