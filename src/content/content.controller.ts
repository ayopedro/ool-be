import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { hasScope, type RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  announcement,
  array,
  createdEvent,
  event,
} from '../common/swagger-models';
import {
  CreateAnnouncementDto,
  CreateEventRequestDto,
  UpdateAnnouncementDto,
  UpdateEventDto,
} from './content.dto';
import { ContentService } from './content.service';

@Controller()
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Get('events')
  @ApiEnvelope(200, array(event))
  @ApiTags('Events')
  @ApiOperation({ summary: 'List events' })
  @IsPublic()
  events() {
    return this.content.events();
  }

  @Get('events/pending')
  @ApiEnvelope(200, array(event))
  @ApiTags('Events')
  @ApiOperation({
    summary: 'List events waiting for approval',
    description: 'Requires the admin role and events:write or content:publish.',
  })
  @AdminScopes('events:write', 'content:publish')
  pendingEvents() {
    return this.content.pendingEvents();
  }

  @Get('events/:id')
  @ApiEnvelope(200, event)
  @ApiErrors(400, 404)
  @ApiTags('Events')
  @ApiOperation({ summary: 'Get an event' })
  @IsPublic()
  event(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.event(id);
  }

  @Post('events')
  @Audit('event_create')
  @ApiEnvelope(201, createdEvent)
  @ApiErrors(400)
  @ApiTags('Events')
  @ApiOperation({
    summary: 'Create an event',
    description:
      'Requires the admin role. Without content:publish the event is created waiting for approval. Creating an announcement also requires announcements:write. startsAt and startTimezone must be set or cleared together and match the event date and timezone offset.',
  })
  @AdminScopes('events:write')
  createEvent(@Req() req: RequestWithUser, @Body() dto: CreateEventRequestDto) {
    if (dto.createAnnouncement && !hasScope(req.user, 'announcements:write')) {
      throw new ForbiddenException();
    }
    return this.content.createEvent(
      dto,
      hasScope(req.user, 'content:publish') ? 'PUBLISHED' : 'PENDING_APPROVAL',
    );
  }

  @Patch('events/:id')
  @Audit('event_update')
  @ApiEnvelope(200, event)
  @ApiErrors(400, 404)
  @ApiTags('Events')
  @ApiOperation({
    summary: 'Update an event',
    description:
      'Requires the admin role. Update startsAt and startTimezone together; they must match the event date and timezone offset.',
  })
  @AdminScopes('events:write')
  updateEvent(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEventDto,
  ) {
    return this.content.updateEvent(id, dto);
  }

  @Post('events/:id/submit')
  @Audit('event_submit')
  @ApiEnvelope(201, event)
  @ApiErrors(400, 404, 409)
  @ApiTags('Events')
  @ApiOperation({ summary: 'Submit an event for approval' })
  @AdminScopes('events:write')
  submitEvent(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.moveEvent(id, ['DRAFT'], 'PENDING_APPROVAL');
  }

  @Post('events/:id/publish')
  @Audit('event_publish')
  @ApiEnvelope(201, event)
  @ApiErrors(400, 404, 409)
  @ApiTags('Events')
  @ApiOperation({
    summary: 'Publish or approve an event',
    description: 'Requires the admin role and content:publish.',
  })
  @AdminScopes('content:publish')
  publishEvent(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.moveEvent(
      id,
      ['DRAFT', 'PENDING_APPROVAL'],
      'PUBLISHED',
    );
  }

  @Post('events/:id/reject')
  @Audit('event_reject')
  @ApiEnvelope(201, event)
  @ApiErrors(400, 404, 409)
  @ApiTags('Events')
  @ApiOperation({
    summary: 'Reject an event waiting for approval',
    description: 'Requires the admin role and content:publish.',
  })
  @AdminScopes('content:publish')
  rejectEvent(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.moveEvent(id, ['PENDING_APPROVAL'], 'DRAFT');
  }

  @Get('announcements')
  @ApiEnvelope(200, array(announcement))
  @ApiTags('Announcements')
  @ApiOperation({ summary: 'List published announcements' })
  @IsPublic()
  announcements() {
    return this.content.announcements();
  }

  @Get('announcements/drafts')
  @ApiEnvelope(200, array(announcement))
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'List announcement drafts and ones waiting for approval',
    description: 'Requires the admin role.',
  })
  @AdminScopes('announcements:write', 'content:publish')
  drafts() {
    return this.content.drafts();
  }

  @Post('announcements')
  @Audit('announcement_create')
  @ApiEnvelope(201, announcement)
  @ApiErrors(400)
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Create an announcement draft',
    description: 'Requires the admin role.',
  })
  @AdminScopes('announcements:write')
  createAnnouncement(
    @Req() req: RequestWithUser,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.content.createAnnouncement(dto);
  }

  @Patch('announcements/:id')
  @Audit('announcement_update')
  @ApiEnvelope(200, announcement)
  @ApiErrors(400, 404, 409)
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Update an announcement draft',
    description: 'Requires the admin role.',
  })
  @AdminScopes('announcements:write')
  updateAnnouncement(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    return this.content.updateAnnouncement(id, dto);
  }

  @Post('announcements/:id/submit')
  @Audit('announcement_submit')
  @ApiEnvelope(201, announcement)
  @ApiErrors(400, 404, 409)
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Submit an announcement draft for approval',
    description: 'Requires the admin role and announcements:write.',
  })
  @AdminScopes('announcements:write')
  submit(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.submit(id);
  }

  @Post('announcements/:id/reject')
  @Audit('announcement_reject')
  @ApiEnvelope(201, announcement)
  @ApiErrors(400, 404, 409)
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Reject an announcement waiting for approval',
    description:
      'Sends it back as a draft. Requires the admin role and content:publish.',
  })
  @AdminScopes('content:publish')
  reject(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.reject(id);
  }

  @Post('announcements/:id/publish')
  @Audit('announcement_publish')
  @ApiEnvelope(201, announcement)
  @ApiErrors(400, 404, 409)
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Publish or approve an announcement',
    description: 'Requires the admin role and content:publish.',
  })
  @AdminScopes('content:publish')
  publish(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.publish(id);
  }

  @Delete('announcements/:id')
  @Audit('announcement_delete')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  @ApiTags('Announcements')
  @ApiOperation({
    summary: 'Delete an announcement',
    description: 'Requires the admin role and announcements:write scope.',
  })
  @AdminScopes('announcements:write')
  deleteAnnouncement(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.content.deleteAnnouncement(id);
  }
}
