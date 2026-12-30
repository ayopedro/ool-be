import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { Audit } from '../audit/audit-action.decorator';
import {
  isAdminWith,
  type AuthenticatedRequest,
  type RequestWithUser,
} from '../auth/authenticated-request';

const MANAGE_SCOPE = 'fellowships:manage';
const asManager = (request: RequestWithUser) =>
  isAdminWith(request.user, MANAGE_SCOPE);
import {
  ApiBearerAuth,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  approvedFellowshipMembership,
  array,
  fellowshipLocation,
  fellowshipMember,
  fellowshipMemberRequest,
  fellowshipMembership,
  fellowshipPost,
  fellowshipPostWithReplies,
  fellowshipRequest,
  page,
} from '../common/swagger-models';
import {
  CreateFellowshipDto,
  CreateFellowshipPostDto,
  FellowshipDirectoryQueryDto,
  SetFellowshipLeaderDto,
} from './fellowships.dto';
import { FellowshipsService } from './fellowships.service';

const fellowshipSchema = {
  type: 'object' as const,
  required: [
    'id',
    'slug',
    'name',
    'description',
    'area',
    'meetingDayOfWeek',
    'meetingStartTime',
    'timezone',
    'meetingMode',
    'onlineMeetingUrl',
    'venueName',
    'leader',
    'leaderName',
    'memberCount',
    'currentUserMembershipState',
  ],
  properties: {
    id: { type: 'string' as const },
    slug: { type: 'string' as const },
    name: { type: 'string' as const },
    description: { type: 'string' as const },
    area: { type: 'string' as const },
    meetingDayOfWeek: { type: 'integer' as const },
    meetingStartTime: { type: 'string' as const },
    timezone: { type: 'string' as const },
    meetingMode: {
      type: 'string' as const,
      enum: ['ONLINE', 'IN_PERSON', 'HYBRID'],
    },
    onlineMeetingUrl: {
      type: 'string' as const,
      nullable: true,
      description:
        "Only for the fellowship's members and leader, and admins with fellowships:manage; null otherwise.",
    },
    venueName: { type: 'string' as const, nullable: true },
    leader: {
      type: 'object' as const,
      nullable: true,
      required: ['id', 'memberId', 'displayName'],
      properties: {
        id: { type: 'string' as const },
        memberId: { type: 'string' as const },
        displayName: { type: 'string' as const },
      },
    },
    leaderName: { type: 'string' as const, nullable: true },
    memberCount: {
      type: 'integer' as const,
      nullable: true,
      description: 'Only for signed-in people; null otherwise.',
    },
    pendingRequests: {
      type: 'integer' as const,
      description: 'Join requests waiting; only for fellowship admins.',
    },
    currentUserMembershipState: {
      type: 'string' as const,
      nullable: true,
      enum: ['NONE', 'PENDING', 'MEMBER', 'LEADER', null],
    },
    myPermissions: {
      type: 'array' as const,
      items: { type: 'string' as const, enum: ['ROTA', 'REQUESTS', 'WALL'] },
      description:
        'What the leader has handed the viewer; only on a single fellowship.',
    },
  },
};

@ApiTags('Fellowships')
@Controller('fellowships')
export class FellowshipsController {
  constructor(private readonly fellowships: FellowshipsService) {}

  @Get()
  @ApiOperation({
    summary: 'List fellowships',
    description:
      'Authentication is optional. If supplied, the access token must be valid.',
  })
  @ApiSecurity({})
  @ApiBearerAuth('access-token')
  @ApiErrors(400, 401, 500)
  @ApiEnvelope(200, {
    type: 'object',
    required: ['items', 'nextCursor'],
    properties: {
      items: { type: 'array', items: fellowshipSchema },
      nextCursor: { type: 'string', nullable: true },
    },
  })
  @OptionalAuth()
  list(
    @Query() query: FellowshipDirectoryQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.fellowships.list(
      query,
      request.user?.id,
      request.user ? isAdminWith(request.user, MANAGE_SCOPE) : false,
    );
  }

  @Get('mine')
  @ApiEnvelope(200, array(fellowshipSchema))
  @ApiOperation({ summary: 'List my fellowships' })
  mine(@Req() request: RequestWithUser) {
    return this.fellowships.mine(request.user.id);
  }

  @Get('my-requests')
  @ApiEnvelope(200, array(fellowshipRequest))
  @ApiOperation({ summary: 'List my fellowship membership requests' })
  myRequests(@Req() request: RequestWithUser) {
    return this.fellowships.myRequests(request.user.id);
  }

  @Post()
  @Audit('fellowship_create')
  @ApiEnvelope(201, fellowshipSchema)
  @ApiErrors(400, 401, 403)
  @ApiOperation({
    summary: 'Create a fellowship',
    description: 'Requires the admin role and fellowships:create scope.',
  })
  @AdminScopes('fellowships:create')
  create(@Body() dto: CreateFellowshipDto, @Req() request: RequestWithUser) {
    return this.fellowships.create(dto, request.user.id);
  }

  @Put(':id')
  @Audit('fellowship_update')
  @ApiEnvelope(200, fellowshipSchema)
  @ApiErrors(400, 401, 403, 404, 409)
  @ApiOperation({
    summary: 'Update a fellowship',
    description: 'Requires the admin role and fellowships:manage scope.',
  })
  @AdminScopes('fellowships:manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateFellowshipDto,
    @Req() request: RequestWithUser,
  ) {
    const updated = await this.fellowships.update(id, dto, request.user.id);
    request.auditTarget = updated.name;
    return updated;
  }

  @Get(':id/members')
  @ApiEnvelope(200, array(fellowshipMember))
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'List fellowship members',
    description:
      'Leader first, then by name. For the fellowship’s members; what each person was handed (permissions) only shows to its leader, rota helpers and admins with fellowships:manage.',
  })
  members(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.members(id, request.user.id, asManager(request));
  }

  @Put(':id/leader')
  @Audit('fellowship_leader_change')
  @ApiEnvelope(200, fellowshipSchema)
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({
    summary: 'Choose the fellowship leader',
    description:
      'The leader must already be an active member of the fellowship; null leaves it without one. Requires the admin role and fellowships:manage scope.',
  })
  @AdminScopes('fellowships:manage')
  async setLeader(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetFellowshipLeaderDto,
    @Req() request: RequestWithUser,
  ) {
    const updated = await this.fellowships.setLeader(
      id,
      dto.memberId,
      request.user.id,
    );
    request.auditTarget = updated.name;
    return updated;
  }

  @Delete(':id/members/:memberId')
  @Audit('fellowship_member_remove')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 403, 404, 409)
  @ApiOperation({
    summary: 'Remove a fellowship member',
    description:
      'The current leader cannot be removed. Requires fellowship leadership, or the admin role with fellowships:manage.',
  })
  removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.removeMember(
      id,
      memberId,
      request.user.id,
      asManager(request),
    );
  }

  @Get(':id/membership-requests')
  @ApiEnvelope(200, array(fellowshipMemberRequest))
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'List fellowship membership requests',
    description:
      'Requires fellowship leadership, or the admin role with fellowships:manage.',
  })
  requests(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.requests(id, request.user.id, asManager(request));
  }

  @Post(':id/membership-requests')
  @Audit('fellowship_membership_request')
  @ApiEnvelope(201, fellowshipMembership)
  @ApiErrors(400, 403, 404)
  @ApiOperation({ summary: 'Request fellowship membership' })
  requestMembership(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.requestMembership(id, request.user.id);
  }

  @Post(':id/membership-requests/:memberId/approve')
  @Audit('fellowship_membership_approve')
  @ApiEnvelope(201, approvedFellowshipMembership)
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'Approve fellowship membership',
    description:
      'Requires fellowship leadership, or the admin role with fellowships:manage.',
  })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.approve(
      id,
      memberId,
      request.user.id,
      asManager(request),
    );
  }

  @Delete(':id/membership-requests/:memberId')
  @Audit('fellowship_membership_reject')
  @ApiOperation({
    summary: 'Reject a fellowship membership request',
    description:
      'Requires fellowship leadership, or the admin role with fellowships:manage.',
  })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 403, 404)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.reject(
      id,
      memberId,
      request.user.id,
      asManager(request),
    );
  }

  @Get(':id/meeting-location')
  @ApiEnvelope(200, fellowshipLocation)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: 'Get a fellowship meeting location' })
  meetingLocation(@Param('id', ParseUUIDPipe) id: string) {
    return this.fellowships.meetingLocation(id);
  }

  @Get(':id/posts')
  @ApiEnvelope(200, page(fellowshipPostWithReplies))
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({
    summary: 'List fellowship posts',
    description:
      "For the fellowship's members and leader, and admins with fellowships:manage. Anyone else gets 403.",
  })
  async posts(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FellowshipDirectoryQueryDto,
    @Req() request: RequestWithUser,
  ) {
    await this.fellowships.requireInsider(
      id,
      request.user.id,
      asManager(request),
    );
    return this.fellowships.posts(
      id,
      query.cursor,
      query.limit,
      request.user.id,
    );
  }

  @Post(':id/posts')
  @Audit('fellowship_post_create')
  @ApiEnvelope(201, fellowshipPost)
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'Create a fellowship post',
    description: 'Requires fellowship membership or leadership.',
  })
  createPost(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateFellowshipPostDto,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.createPost(id, dto, request.user.id);
  }

  @Delete(':id/posts/:postId')
  @Audit('fellowship_post_delete')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'Delete a fellowship post or reply',
    description:
      'Allowed for the author, the fellowship leader, or the admin role with fellowships:manage. Deleting a post also deletes its replies.',
  })
  deletePost(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.deletePost(
      id,
      postId,
      request.user.id,
      asManager(request),
    );
  }

  @Get(':id/posts/:postId/replies')
  @ApiEnvelope(200, page(fellowshipPost))
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({
    summary: 'List fellowship post replies',
    description:
      "For the fellowship's members and leader, and admins with fellowships:manage. Anyone else gets 403.",
  })
  async replies(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Query() query: FellowshipDirectoryQueryDto,
    @Req() request: RequestWithUser,
  ) {
    await this.fellowships.requireInsider(
      id,
      request.user.id,
      asManager(request),
    );
    return this.fellowships.replies(
      id,
      postId,
      query.cursor,
      query.limit,
      request.user.id,
    );
  }

  @Post(':id/posts/:postId/replies')
  @Audit('fellowship_reply_create')
  @ApiEnvelope(201, fellowshipPost)
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'Reply to a fellowship post',
    description: 'Requires fellowship membership or leadership.',
  })
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Body() dto: CreateFellowshipPostDto,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.reply(id, postId, dto, request.user.id);
  }

  @Get(':slug')
  @ApiOperation({
    summary: 'Get a fellowship by slug or ID',
    description:
      'Authentication is optional. If supplied, the access token must be valid.',
  })
  @ApiSecurity({})
  @ApiBearerAuth('access-token')
  @ApiErrors(401, 404, 500)
  @ApiEnvelope(200, fellowshipSchema)
  @OptionalAuth()
  get(@Param('slug') slug: string, @Req() request: AuthenticatedRequest) {
    return this.fellowships.get(
      slug,
      request.user?.id,
      request.user ? isAdminWith(request.user, MANAGE_SCOPE) : false,
    );
  }
}
