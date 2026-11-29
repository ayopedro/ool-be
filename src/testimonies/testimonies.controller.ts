import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import {
  array,
  moderationTestimony,
  page,
  testimonyWallItem,
  publicTestimony,
  submittedTestimony,
} from '../common/swagger-models';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { FeedQueryDto, SetReactionDto } from '../feed/feed.dto';
import { SubmitTestimonyDto } from './testimonies.dto';
import { TestimoniesService } from './testimonies.service';

function requireAdmin(request: RequestWithUser) {
  if (request.user.role.name !== 'admin') throw new ForbiddenException();
}

@ApiTags('Testimonies')
@Controller('testimonies')
export class TestimoniesController {
  constructor(
    @Inject(TestimoniesService)
    private readonly testimonies: TestimoniesService,
  ) {}

  @Get()
  @IsPublic()
  @ApiOperation({ summary: 'List approved testimonies' })
  @ApiEnvelope(200, array(publicTestimony))
  publicList() {
    return this.testimonies.publicList();
  }

  @Get('wall')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Testimony wall',
    description:
      'Approved testimonies from everyone plus all of my own, including pending and rejected ones. Anonymous testimonies hide the author name from others.',
  })
  @ApiEnvelope(200, page(testimonyWallItem))
  @ApiErrors(400, 401, 403)
  wall(@Req() request: RequestWithUser, @Query() query: FeedQueryDto) {
    return this.testimonies.wall(request.user.id, query);
  }

  @Put(':id/reaction')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'React to an approved testimony' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  addReaction(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetReactionDto,
  ) {
    return this.testimonies.setReaction(request.user.id, id, dto.reaction);
  }

  @Delete(':id/reaction')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Remove my reaction from a testimony' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  removeReaction(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.testimonies.setReaction(request.user.id, id, null);
  }

  @Post()
  @Audit('testimony_submit')
  @ApiOperation({ summary: 'Submit a testimony for review' })
  @ApiEnvelope(201, submittedTestimony)
  @ApiErrors(400, 404)
  submit(@Req() request: RequestWithUser, @Body() dto: SubmitTestimonyDto) {
    return this.testimonies.submit(request.user.id, dto);
  }

  @Get('pending')
  @Scopes('testimonies:moderate')
  @ApiOperation({
    summary: 'List testimonies awaiting review',
    description: 'Requires the admin role.',
  })
  @ApiEnvelope(200, array(moderationTestimony))
  pending(@Req() request: RequestWithUser) {
    requireAdmin(request);
    return this.testimonies.pending();
  }

  @Post(':id/approve')
  @Audit('testimony_approve')
  @Scopes('testimonies:moderate')
  @ApiOperation({
    summary: 'Approve a pending testimony',
    description: 'Requires the admin role.',
  })
  @ApiEnvelope(201, moderationTestimony)
  @ApiErrors(400, 404, 409)
  approve(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    requireAdmin(request);
    return this.testimonies.review(id, 'APPROVED');
  }

  @Post(':id/reject')
  @Audit('testimony_reject')
  @Scopes('testimonies:moderate')
  @ApiOperation({
    summary: 'Reject a pending testimony',
    description: 'Requires the admin role.',
  })
  @ApiEnvelope(201, moderationTestimony)
  @ApiErrors(400, 404, 409)
  reject(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    requireAdmin(request);
    return this.testimonies.review(id, 'REJECTED');
  }
}
