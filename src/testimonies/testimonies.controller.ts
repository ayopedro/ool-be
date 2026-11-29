import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import {
  array,
  moderationTestimony,
  publicTestimony,
  submittedTestimony,
} from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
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
