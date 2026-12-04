import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  DepartmentPostDto as WallPostDto,
  DepartmentWallQueryDto as WallQueryDto,
} from '../departments/department-wall.controller';
import { ContentService } from '../content/content.service';
import { CreateEventDto, UpdateEventDto } from '../content/content.dto';
import { GroupWallService } from './group-wall.service';

@ApiTags('Group walls')
@Controller('groups')
export class GroupWallController {
  constructor(
    private readonly walls: GroupWallService,
    private readonly content: ContentService,
  ) {}

  @Get(':group/events')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'A group’s upcoming events',
    description: 'Its members, and admins who can view group members.',
  })
  @ApiErrors(401, 404)
  async events(@Req() request: RequestWithUser, @Param('group') group: string) {
    const { groupId } = await this.walls.eventAccess(request.user, group);
    return this.content.scopedEvents({ groupId });
  }

  private async manage(request: RequestWithUser, group: string) {
    const access = await this.walls.eventAccess(request.user, group);
    if (!access.canManage) throw new ForbiddenException();
    return { groupId: access.groupId };
  }

  @Post(':group/events')
  @Audit('event_create')
  @ApiOperation({
    summary: 'Create an event for a group',
    description:
      'For admins who manage group members or events. Reminders go to the group’s members.',
  })
  @ApiErrors(400, 401, 403, 404)
  async createEvent(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Body() dto: CreateEventDto,
  ) {
    return this.content.createScopedEvent(
      await this.manage(request, group),
      dto,
    );
  }

  @Patch(':group/events/:eventId')
  @Audit('event_update')
  @ApiOperation({ summary: 'Update a group’s event' })
  @ApiErrors(400, 401, 403, 404)
  async updateEvent(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateEventDto,
  ) {
    return this.content.updateScopedEvent(
      await this.manage(request, group),
      eventId,
      dto,
    );
  }

  @Audit('group_event_delete')
  @Delete(':group/events/:eventId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a group’s event' })
  @ApiErrors(400, 401, 403, 404)
  async deleteEvent(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    await this.content.deleteScopedEvent(
      await this.manage(request, group),
      eventId,
    );
    return null;
  }

  @Get(':group/wall')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Your access to a group wall (by id or slug)' })
  @ApiErrors(401, 404)
  access(@Req() request: RequestWithUser, @Param('group') group: string) {
    return this.walls.access(request.user, group);
  }

  @Get(':group/posts')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Group wall posts',
    description:
      'Private to the group: its members, and admins who can view group members.',
  })
  @ApiErrors(400, 401, 404)
  posts(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Query() query: WallQueryDto,
  ) {
    return this.walls.posts(request.user, group, query.cursor, query.limit);
  }

  @Audit('group_post_create')
  @Post(':group/posts')
  @ApiOperation({
    summary: 'Post on a group wall',
    description: 'Members of the group.',
  })
  @ApiErrors(400, 401, 403, 404)
  create(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Body() dto: WallPostDto,
  ) {
    return this.walls.createPost(request.user, group, dto.content);
  }

  @Get(':group/posts/:postId/replies')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Replies to a group wall post' })
  @ApiErrors(400, 401, 404)
  replies(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Query() query: WallQueryDto,
  ) {
    return this.walls.replies(request.user, group, postId, query.cursor);
  }

  @Audit('group_reply_create')
  @Post(':group/posts/:postId/replies')
  @ApiOperation({ summary: 'Reply to a group wall post' })
  @ApiErrors(400, 401, 403, 404)
  reply(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Body() dto: WallPostDto,
  ) {
    return this.walls.createPost(request.user, group, dto.content, postId);
  }

  @Delete(':group/posts/:postId')
  @Audit('group_post_delete')
  @ApiEnvelope(200, nullData)
  @ApiOperation({
    summary: 'Delete a group wall post or reply',
    description: 'The author, or an admin who manages group members.',
  })
  @ApiErrors(400, 401, 403, 404)
  remove(
    @Req() request: RequestWithUser,
    @Param('group') group: string,
    @Param('postId', ParseUUIDPipe) postId: string,
  ) {
    return this.walls.deletePost(request.user, group, postId);
  }
}
