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
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import {
  CreateFellowshipDto,
  CreateFellowshipPostDto,
  FellowshipDirectoryQueryDto,
} from './fellowships.dto';
import { FellowshipsService } from './fellowships.service';

@Controller('fellowships')
export class FellowshipsController {
  constructor(
    @Inject(FellowshipsService)
    private readonly fellowships: FellowshipsService,
  ) {}

  @Get()
  @OptionalAuth()
  list(
    @Query() query: FellowshipDirectoryQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.fellowships.list(query, request.user?.id);
  }

  @Get('mine')
  mine(@Req() request: RequestWithUser) {
    return this.fellowships.mine(request.user.id);
  }

  @Get('my-requests')
  myRequests(@Req() request: RequestWithUser) {
    return this.fellowships.myRequests(request.user.id);
  }

  @Post()
  create(@Body() dto: CreateFellowshipDto, @Req() request: RequestWithUser) {
    return this.fellowships.create(dto, request.user.id);
  }

  @Get(':id/membership-requests')
  requests(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.requests(id, request.user.id);
  }

  @Post(':id/membership-requests')
  requestMembership(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.requestMembership(id, request.user.id);
  }

  @Post(':id/membership-requests/:memberId/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.approve(id, memberId, request.user.id);
  }

  @Delete(':id/membership-requests/:memberId')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.reject(id, memberId, request.user.id);
  }

  @Get(':id/meeting-location')
  meetingLocation(@Param('id', ParseUUIDPipe) id: string) {
    return this.fellowships.meetingLocation(id);
  }

  @Get(':id/posts')
  @OptionalAuth()
  posts(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FellowshipDirectoryQueryDto,
  ) {
    return this.fellowships.posts(id, query.cursor, query.limit);
  }

  @Post(':id/posts')
  createPost(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateFellowshipPostDto,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.createPost(id, dto, request.user.id);
  }

  @Get(':id/posts/:postId/replies')
  @OptionalAuth()
  replies(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Query() query: FellowshipDirectoryQueryDto,
  ) {
    return this.fellowships.replies(id, postId, query.cursor, query.limit);
  }

  @Post(':id/posts/:postId/replies')
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Body() dto: CreateFellowshipPostDto,
    @Req() request: RequestWithUser,
  ) {
    return this.fellowships.reply(id, postId, dto, request.user.id);
  }

  @Get(':slug')
  @OptionalAuth()
  get(@Param('slug') slug: string, @Req() request: AuthenticatedRequest) {
    return this.fellowships.get(slug, request.user?.id);
  }
}
