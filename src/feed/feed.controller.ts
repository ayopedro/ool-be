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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { object, page } from '../common/swagger-models';
import { CreateMemberPostDto, FeedQueryDto } from './feed.dto';
import { FeedService } from './feed.service';

const feedItem = object(
  {
    id: { type: 'string' },
    sourceId: { type: 'string', format: 'uuid' },
    type: {
      type: 'string',
      enum: ['ANNOUNCEMENT', 'FELLOWSHIP_POST', 'RECOGNITION', 'MEMBER_POST'],
    },
    createdAt: { type: 'string', format: 'date-time' },
    text: { type: 'string' },
    author: {
      oneOf: [
        {
          type: 'object',
          properties: {
            id: { type: 'string', nullable: true },
            displayName: { type: 'string', nullable: true },
          },
        },
        { type: 'object', nullable: true, enum: [null] },
      ],
    },
    isOwner: { type: 'boolean' },
    title: { type: 'string' },
    fellowshipId: { type: 'string', format: 'uuid' },
    fellowshipName: { type: 'string' },
    recipientName: { type: 'string' },
  },
  ['title', 'fellowshipId', 'fellowshipName', 'recipientName'],
);

@ApiTags('Feed')
@ApiBearerAuth('access-token')
@Controller('feed')
export class FeedController {
  constructor(@Inject(FeedService) private readonly feed: FeedService) {}

  @Get()
  @ApiEnvelope(200, page(feedItem))
  @ApiErrors(400, 401, 403)
  @ApiOperation({
    summary: 'List my personalized feed',
    description:
      'Requires a signed-in member. Includes published announcements, public recognitions, member posts, and posts from approved fellowships the member belongs to.',
  })
  list(@Req() request: RequestWithUser, @Query() query: FeedQueryDto) {
    return this.feed.list(request.user.id, query);
  }

  @Post('posts')
  @ApiEnvelope(201, feedItem)
  @ApiErrors(400, 401, 403)
  @ApiOperation({
    summary: 'Create a text post',
    description: 'Requires a signed-in member profile.',
  })
  createPost(
    @Req() request: RequestWithUser,
    @Body() dto: CreateMemberPostDto,
  ) {
    return this.feed.createPost(request.user.id, dto);
  }

  @Delete('posts/:sourceId')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 404)
  @ApiOperation({
    summary: 'Delete my text post',
    description: 'Only the post author can delete it.',
  })
  deletePost(
    @Req() request: RequestWithUser,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
  ) {
    return this.feed.deletePost(request.user.id, sourceId);
  }
}
