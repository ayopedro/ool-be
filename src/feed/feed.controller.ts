import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  ParseEnumPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  isAdminWith,
  type RequestWithUser,
} from '../auth/authenticated-request';
import { Audit } from '../audit/audit-action.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { array, object, page } from '../common/swagger-models';
import { FeedReactionType } from '../generated/prisma/enums';
import {
  CommentQueryDto,
  CreateCommentDto,
  CreateMemberPostDto,
  FeedQueryDto,
  SetReactionDto,
} from './feed.dto';
import { FeedService, FeedType } from './feed.service';

const feedItem = object(
  {
    id: { type: 'string' },
    sourceId: { type: 'string', format: 'uuid' },
    type: {
      type: 'string',
      enum: ['ANNOUNCEMENT', 'FELLOWSHIP_POST', 'RECOGNITION', 'MEMBER_POST'],
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description:
        'Publication time for announcements, or creation time for other items. Null for historical announcements with unknown publication time.',
    },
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
    reactionCounts: object({
      LIKE: { type: 'integer', minimum: 0 },
      LOVE: { type: 'integer', minimum: 0 },
      PRAY: { type: 'integer', minimum: 0 },
      CELEBRATE: { type: 'integer', minimum: 0 },
      LAUGH: { type: 'integer', minimum: 0 },
    }),
    myReaction: {
      type: 'string',
      enum: Object.values(FeedReactionType),
      nullable: true,
    },
    title: { type: 'string' },
    images: {
      type: 'array',
      items: { type: 'string' },
      description: "Photos on a member's post, in order.",
    },
    fellowshipId: { type: 'string', format: 'uuid' },
    fellowshipName: { type: 'string' },
    recipientName: { type: 'string' },
  },
  ['title', 'images', 'fellowshipId', 'fellowshipName', 'recipientName'],
);

@ApiTags('Feed')
@ApiBearerAuth('access-token')
@Controller('feed')
export class FeedController {
  constructor(private readonly feed: FeedService) {}

  @Get()
  @ApiEnvelope(200, page(feedItem))
  @ApiErrors(400, 401, 403)
  @ApiOperation({
    summary: 'List my personalised feed',
    description:
      'Requires a signed-in member. Includes published announcements, public recognitions, member posts, and posts from approved fellowships the member belongs to. Announcements with unknown publication times appear last.',
  })
  list(@Req() request: RequestWithUser, @Query() query: FeedQueryDto) {
    return this.feed.list(request.user.id, query);
  }

  @Get('items/:type/:sourceId')
  @ApiParam({ name: 'type', enum: FeedType })
  @ApiEnvelope(200, feedItem)
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({
    summary: 'Get one feed item',
    description:
      'Returns a single item the member can see, as it appears in the feed. Used to open a post from a notification.',
  })
  item(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(FeedType)) type: FeedType,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
  ) {
    return this.feed.item(request.user.id, type, sourceId);
  }

  @Post('posts')
  @Audit('feed_post_create')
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
  @Audit('feed_post_delete')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 404)
  @ApiOperation({
    summary: 'Delete a text post',
    description:
      'Allowed for the post author, or the admin role with feed:moderate.',
  })
  deletePost(
    @Req() request: RequestWithUser,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
  ) {
    return this.feed.deletePost(
      request.user.id,
      sourceId,
      isAdminWith(request.user, 'feed:moderate'),
    );
  }

  @Audit('feed_reaction')
  @Put('items/:type/:sourceId/reaction')
  @ApiParam({ name: 'type', enum: FeedType })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({ summary: 'Add a reaction to a visible feed item' })
  addReaction(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(FeedType)) type: FeedType,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Body() dto: SetReactionDto,
  ) {
    return this.feed.setReaction(request.user.id, type, sourceId, dto.reaction);
  }

  @Audit('feed_reaction_remove')
  @Delete('items/:type/:sourceId/reaction')
  @ApiParam({ name: 'type', enum: FeedType })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({ summary: 'Remove a reaction from a visible feed item' })
  removeReaction(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(FeedType)) type: FeedType,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
  ) {
    return this.feed.setReaction(request.user.id, type, sourceId, null);
  }

  @Get('items/:type/:sourceId/reactions')
  @ApiParam({ name: 'type', enum: FeedType })
  @ApiEnvelope(
    200,
    array(
      object({
        reaction: { type: 'string', enum: Object.values(FeedReactionType) },
        member: object({
          id: { type: 'string', format: 'uuid' },
          displayName: { type: 'string' },
          photoUrl: { type: 'string', nullable: true },
        }),
        isMe: { type: 'boolean' },
      }),
    ),
  )
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({
    summary: 'List who reacted to a feed item',
    description:
      'Each reaction with the member who gave it, grouped by reaction and then by name (up to 500). Members who left, or who are blocked either way, are left out.',
  })
  listReactions(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(FeedType)) type: FeedType,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
  ) {
    return this.feed.listReactions(request.user.id, type, sourceId);
  }

  @Get('items/:type/:sourceId/comments')
  @ApiParam({ name: 'type', enum: FeedType })
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({
    summary: 'List comments on a feed item',
    description:
      'Recognitions and member posts take comments (announcements only take reactions). Returns up to `limit` (default 20), oldest first; pass `before` to load earlier ones.',
  })
  listComments(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(FeedType)) type: FeedType,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Query() query: CommentQueryDto,
  ) {
    return this.feed.listComments(
      request.user.id,
      type,
      sourceId,
      query,
      isAdminWith(request.user, 'feed:moderate'),
    );
  }

  @Audit('feed_comment_create')
  @Post('items/:type/:sourceId/comments')
  @ApiParam({ name: 'type', enum: FeedType })
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({ summary: 'Comment on a feed item' })
  createComment(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(FeedType)) type: FeedType,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.feed.createComment(request.user.id, type, sourceId, dto.body);
  }

  @Audit('comment_reaction')
  @Put('comments/:commentId/reaction')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({ summary: 'React to a comment' })
  reactToComment(
    @Req() request: RequestWithUser,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() dto: SetReactionDto,
  ) {
    return this.feed.setCommentReaction(
      request.user.id,
      commentId,
      dto.reaction,
    );
  }

  @Audit('comment_reaction_remove')
  @Delete('comments/:commentId/reaction')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  @ApiOperation({ summary: 'Remove your reaction from a comment' })
  removeCommentReaction(
    @Req() request: RequestWithUser,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ) {
    return this.feed.setCommentReaction(request.user.id, commentId, null);
  }

  @Delete('comments/:commentId')
  @Audit('feed_comment_delete')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 404)
  @ApiOperation({
    summary: 'Delete a comment',
    description:
      "Allowed for the comment's author, the author of the post it is on, or the admin role with feed:moderate.",
  })
  deleteComment(
    @Req() request: RequestWithUser,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ) {
    return this.feed.deleteComment(
      request.user.id,
      commentId,
      isAdminWith(request.user, 'feed:moderate'),
    );
  }
}
