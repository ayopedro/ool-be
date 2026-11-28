import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type {
  AuthenticatedRequest,
  RequestWithUser,
} from '../auth/authenticated-request';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  CreateFellowshipDto,
  CreateFellowshipPostDto,
  FellowshipDirectoryQueryDto,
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
    onlineMeetingUrl: { type: 'string' as const, nullable: true },
    venueName: { type: 'string' as const, nullable: true },
    leader: {
      type: 'object' as const,
      required: ['id', 'memberId', 'displayName'],
      properties: {
        id: { type: 'string' as const },
        memberId: { type: 'string' as const },
        displayName: { type: 'string' as const },
      },
    },
    leaderName: { type: 'string' as const },
    memberCount: { type: 'integer' as const },
    currentUserMembershipState: {
      type: 'string' as const,
      nullable: true,
      enum: ['NONE', 'PENDING', 'MEMBER', 'LEADER'],
    },
  },
};

@ApiTags('Fellowships')
@Controller('fellowships')
export class FellowshipsController {
  constructor(
    @Inject(FellowshipsService)
    private readonly fellowships: FellowshipsService,
  ) {}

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
    return this.fellowships.list(query, request.user?.id);
  }

  @Get('mine')
  @ApiOperation({ summary: 'List my fellowships' })
  mine(@Req() request: RequestWithUser) {
    return this.fellowships.mine(request.user.id);
  }

  @Get('my-requests')
  @ApiOperation({ summary: 'List my fellowship membership requests' })
  myRequests(@Req() request: RequestWithUser) {
    return this.fellowships.myRequests(request.user.id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a fellowship' })
  create(@Body() dto: CreateFellowshipDto, @Req() request: RequestWithUser) {
    return this.fellowships.create(dto, request.user.id);
  }

  @Get(':id/membership-requests')
  @ApiOperation({
    summary: 'List fellowship membership requests',
    description: 'Requires fellowship leadership.',
  })
  requests(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.requests(id, request.user.id);
  }

  @Post(':id/membership-requests')
  @ApiOperation({ summary: 'Request fellowship membership' })
  requestMembership(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.requestMembership(id, request.user.id);
  }

  @Post(':id/membership-requests/:memberId/approve')
  @ApiOperation({
    summary: 'Approve fellowship membership',
    description: 'Requires fellowship leadership.',
  })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.approve(id, memberId, request.user.id);
  }

  @Delete(':id/membership-requests/:memberId')
  @ApiOperation({
    summary: 'Reject a fellowship membership request',
    description: 'Requires fellowship leadership.',
  })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 403, 404)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.reject(id, memberId, request.user.id);
  }

  @Get(':id/meeting-location')
  @ApiOperation({ summary: 'Get a fellowship meeting location' })
  meetingLocation(@Param('id', ParseUUIDPipe) id: string) {
    return this.fellowships.meetingLocation(id);
  }

  @Get(':id/posts')
  @ApiOperation({
    summary: 'List fellowship posts',
    description:
      'Authentication is optional. If supplied, the access token must be valid.',
  })
  @OptionalAuth()
  posts(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FellowshipDirectoryQueryDto,
  ) {
    return this.fellowships.posts(id, query.cursor, query.limit);
  }

  @Post(':id/posts')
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

  @Get(':id/posts/:postId/replies')
  @ApiOperation({
    summary: 'List fellowship post replies',
    description:
      'Authentication is optional. If supplied, the access token must be valid.',
  })
  @OptionalAuth()
  replies(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Query() query: FellowshipDirectoryQueryDto,
  ) {
    return this.fellowships.replies(id, postId, query.cursor, query.limit);
  }

  @Post(':id/posts/:postId/replies')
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
    return this.fellowships.get(slug, request.user?.id);
  }
}
