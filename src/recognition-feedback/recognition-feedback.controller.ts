import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  FEEDBACK_READ_SCOPE,
  type RequestWithUser,
} from '../auth/authenticated-request';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { array, object, simpleMember } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  ListRecognitionFeedbackDto,
  RecipientQueryDto,
  SubmitFeedbackDto,
  SubmitRecognitionDto,
} from './recognition-feedback.dto';
import { RecognitionFeedbackService } from './recognition-feedback.service';

const id = { type: 'string', format: 'uuid' } as const;
const text = { type: 'string' } as const;
const authorName = { type: 'string', nullable: true } as const;
const createdAt = { type: 'string', format: 'date-time' } as const;
const nextOffset = { type: 'integer', nullable: true } as const;
const recognition = object({
  id,
  content: text,
  authorName,
  recipient: object({
    type: { type: 'string', enum: ['MEMBER', 'GROUP'] },
    id,
    name: text,
  }),
  createdAt,
});
const feedback = object({ id, content: text, authorName, createdAt });

@ApiTags('Recognition')
@Controller('recognitions')
export class RecognitionFeedbackController {
  constructor(
    @Inject(RecognitionFeedbackService)
    private readonly service: RecognitionFeedbackService,
  ) {}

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
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'List public recognitions' })
  @ApiEnvelope(200, object({ items: array(recognition), nextOffset }))
  @ApiErrors(400, 429)
  list(@Query() query: ListRecognitionFeedbackDto) {
    return this.service.listRecognitions(query);
  }

  @Get(':id')
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'Get a public recognition' })
  @ApiEnvelope(200, recognition)
  @ApiErrors(400, 404, 429)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getRecognition(id);
  }

  @Post()
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Recognise a member, group, department or fellowship',
    description: 'Members cannot recognise themselves.',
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
  constructor(
    @Inject(RecognitionFeedbackService)
    private readonly service: RecognitionFeedbackService,
  ) {}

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
