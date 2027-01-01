import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  FEEDBACK_READ_SCOPE,
  type RequestWithUser,
} from '../auth/authenticated-request';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { array, object, simpleMember } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  ListRecognitionFeedbackDto,
  RecipientQueryDto,
  SubmitFeedbackDto,
  SubmitRecognitionDto,
  AddRecognitionRecipientsDto,
  UpdateRecognitionDto,
  ListRecognitionsDto,
} from './recognition-feedback.dto';
import { RecognitionFeedbackService } from './recognition-feedback.service';
import { Audit } from '../audit/audit-action.decorator';

const id = { type: 'string', format: 'uuid' } as const;
const text = { type: 'string' } as const;
const authorName = { type: 'string', nullable: true } as const;
const createdAt = { type: 'string', format: 'date-time' } as const;
const nextOffset = { type: 'integer', nullable: true } as const;
const recipientType = {
  type: 'string' as const,
  enum: ['MEMBER', 'GROUP', 'DEPARTMENT', 'FELLOWSHIP'],
};
const recognition = object({
  id,
  content: text,
  authorName,
  recipient: object({ type: recipientType, id, name: text }),
  recipients: array(object({ type: recipientType, id, name: text })),
  canEdit: { type: 'boolean' },
  canAddRecipients: { type: 'boolean' },
  canDelete: { type: 'boolean' },
  createdAt,
});
const feedback = object({ id, content: text, authorName, createdAt });

@ApiTags('Recognition')
@Controller('recognitions')
export class RecognitionFeedbackController {
  constructor(private readonly service: RecognitionFeedbackService) {}

  @Get('recipients')
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Search members, groups, departments or fellowships by name',
    description: 'Signed-in members never see themselves in the results.',
  })
  @ApiEnvelope(200, object({ items: array(simpleMember), nextOffset }))
  @ApiErrors(400, 429)
  recipients(
    @Req() request: Partial<RequestWithUser>,
    @Query() query: RecipientQueryDto,
  ) {
    return this.service.recipients(query, request.user);
  }

  @Get()
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'List public recognitions',
    description:
      'view=given lists the ones you wrote; view=received the ones naming you or a group, department or fellowship you belong to. canEdit and canAddRecipients are true only for whoever gave it; canDelete also for admins with feed:moderate.',
  })
  @ApiEnvelope(200, object({ items: array(recognition), nextOffset }))
  @ApiErrors(400, 401, 429)
  list(
    @Req() request: Partial<RequestWithUser>,
    @Query() query: ListRecognitionsDto,
  ) {
    return this.service.listRecognitions(query, request.user);
  }

  @Get(':id')
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'Get a public recognition' })
  @ApiEnvelope(200, recognition)
  @ApiErrors(400, 404, 429)
  get(
    @Req() request: Partial<RequestWithUser>,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getRecognition(id, request.user);
  }

  @Delete(':id')
  @ApiBearerAuth('access-token')
  @Audit('recognition_delete')
  @ApiOperation({
    summary: 'Delete a recognition',
    description:
      'For whoever gave it (when they were signed in), or the admin role with feed:moderate. Its reactions, comments and notifications are deleted too.',
  })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 403, 404)
  remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.deleteRecognition(id, request.user);
  }

  @Patch(':id')
  @ApiBearerAuth('access-token')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Change a recognition: its message, who it names, or both',
    description:
      'Only for whoever gave it (when they were signed in). People and groups can be added, not removed; ones already named are skipped and only the newly named are notified. Up to 20 in all.',
  })
  @ApiEnvelope(200, recognition)
  @ApiErrors(400, 401, 403, 404, 429, 500)
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRecognitionDto,
  ) {
    return this.service.updateRecognition(id, dto, request.user);
  }

  @Post(':id/recipients')
  @ApiBearerAuth('access-token')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Add people, groups, departments or fellowships to a recognition',
    description:
      'Only for whoever gave it (when they were signed in). Ones already named are skipped; only the newly named are notified. Up to 20 in all.',
  })
  @ApiEnvelope(201, recognition)
  @ApiErrors(400, 401, 403, 404, 429, 500)
  addRecipients(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddRecognitionRecipientsDto,
  ) {
    return this.service.addRecipients(id, dto, request.user);
  }

  @Post()
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Recognise members, a group, a department or a fellowship',
    description:
      'Name up to 20 in recipients, mixing people, groups, departments and fellowships. Members cannot recognise themselves.',
  })
  @ApiEnvelope(201, recognition)
  @ApiErrors(400, 404, 429, 500)
  submit(
    @Req() request: Partial<RequestWithUser>,
    @Body() dto: SubmitRecognitionDto,
  ) {
    return this.service.submitRecognition(dto, request.user);
  }
}

@ApiTags('Feedback')
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly service: RecognitionFeedbackService) {}

  @Post()
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Submit private feedback',
    description:
      'Open to everyone. Signed-in members are named from their profile unless they stay anonymous.',
  })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429, 500)
  submit(
    @Req() request: Partial<RequestWithUser>,
    @Body() dto: SubmitFeedbackDto,
  ) {
    return this.service.submitFeedback(dto, request.user);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @AdminScopes(FEEDBACK_READ_SCOPE)
  @ApiOperation({
    summary: 'List private feedback',
    description:
      'Requires the super admin or an admin with feedback:read in an assigned permission profile.',
  })
  @ApiEnvelope(200, object({ items: array(feedback), nextOffset }))
  @ApiErrors(400, 401, 403, 500)
  list(@Query() query: ListRecognitionFeedbackDto) {
    return this.service.listFeedback(query);
  }
}
