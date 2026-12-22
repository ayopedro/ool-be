import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Audit } from '../audit/audit-action.decorator';
import type {
  AuthenticatedRequest,
  RequestWithUser,
} from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  AnswerQuestionDto,
  AskQuestionDto,
  PublishedQueryDto,
  PublishQuestionDto,
  QuestionBankQueryDto,
  QuestionStatusDto,
} from './question-bank.dto';
import { QuestionBankService } from './question-bank.service';

const uuid = { type: 'string', format: 'uuid' } as const;
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const integer = { type: 'integer' } as const;
const boolean = { type: 'boolean' } as const;
const dateTime = { type: 'string', format: 'date-time' } as const;
const nullableDateTime = { ...dateTime, nullable: true } as const;
const audience = { type: 'string', enum: ['PASTOR', 'SUNDAY_SCHOOL'] };
const status = { type: 'string', enum: ['NEW', 'ANSWERED', 'ARCHIVED'] };
const page = (item: ReturnType<typeof object>) => ({
  data: array(item),
  total: integer,
  page: integer,
  pageSize: integer,
  totalPages: integer,
});
const staffQuestion = object({
  id: uuid,
  audience,
  question: text,
  status,
  asker: object({
    kind: {
      type: 'string',
      enum: ['member', 'anonymous-member', 'visitor', 'anonymous'],
    },
    name: nullableText,
    email: nullableText,
  }),
  canReply: boolean,
  answer: nullableText,
  answeredAt: nullableDateTime,
  answeredBy: nullableText,
  published: boolean,
  publicQuestion: nullableText,
  createdAt: dateTime,
});

@ApiTags('Question bank')
@Controller('question-bank')
export class QuestionBankController {
  constructor(private readonly questions: QuestionBankService) {}

  @Post()
  @OptionalAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Ask the pastor or the Sunday school a question',
    description:
      'Anyone can ask. Members are known from their account and can ask anonymously; visitors may leave a name and an email for a reply.',
  })
  @ApiEnvelope(201, object({ id: uuid }))
  @ApiErrors(400)
  ask(@Body() dto: AskQuestionDto, @Req() request: AuthenticatedRequest) {
    return this.questions.ask(dto, request.user);
  }

  @Get('published')
  @IsPublic()
  @ApiOperation({ summary: 'Questions and answers published on the website' })
  @ApiEnvelope(
    200,
    object(
      page(
        object({
          id: uuid,
          audience,
          question: text,
          answer: text,
          publishedAt: dateTime,
        }),
      ),
    ),
  )
  published(@Query() query: PublishedQueryDto) {
    return this.questions.published(query.audience, query.page);
  }

  @Get('mine')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Your questions and their answers' })
  @ApiEnvelope(
    200,
    array(
      object({
        id: uuid,
        audience,
        body: text,
        anonymous: boolean,
        status,
        answer: nullableText,
        answeredAt: nullableDateTime,
        published: boolean,
        createdAt: dateTime,
      }),
    ),
  )
  @ApiErrors(401)
  mine(@Req() request: RequestWithUser) {
    return this.questions.mine(request.user);
  }

  @Get('access')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Which questions you can answer',
    description:
      'PASTOR with the questions:pastor permission; SUNDAY_SCHOOL for the Sunday school department’s leader and members, with that department (sundaySchool) so its page can show the questions.',
  })
  @ApiEnvelope(
    200,
    object({
      audiences: array(audience),
      sundaySchool: {
        ...object({
          id: { type: 'string', format: 'uuid' },
          slug: { type: 'string' },
        }),
        nullable: true,
      },
    }),
  )
  @ApiErrors(401)
  access(@Req() request: RequestWithUser) {
    return this.questions.access(request.user);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The question bank, for those who answer' })
  @ApiEnvelope(
    200,
    object({
      audiences: array(audience),
      counts: { type: 'object', additionalProperties: integer },
      ...page(staffQuestion),
    }),
  )
  @ApiErrors(400, 401, 403)
  list(@Req() request: RequestWithUser, @Query() query: QuestionBankQueryDto) {
    return this.questions.list(request.user, query);
  }

  @Put(':id/answer')
  @Audit('question_answer')
  @ApiOperation({
    summary: 'Answer a question',
    description:
      'Members who asked get a notification; visitors who left an email are emailed.',
  })
  @ApiEnvelope(200, object({ ...staffQuestion.properties, emailed: boolean }))
  @ApiErrors(400, 401, 403, 404)
  answer(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnswerQuestionDto,
  ) {
    return this.questions.answer(request.user, id, dto);
  }

  @Put(':id/publish')
  @Audit('question_publish')
  @ApiOperation({
    summary: 'Publish or unpublish an answered question, without who asked',
  })
  @ApiEnvelope(200, staffQuestion)
  @ApiErrors(400, 401, 403, 404)
  publish(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PublishQuestionDto,
  ) {
    return this.questions.publish(request.user, id, dto);
  }

  @Audit('question_status_update')
  @Put(':id/status')
  @ApiOperation({ summary: 'Archive a question, or bring it back' })
  @ApiEnvelope(200, staffQuestion)
  @ApiErrors(400, 401, 403, 404)
  status(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QuestionStatusDto,
  ) {
    return this.questions.setStatus(request.user, id, dto.archived);
  }
}
