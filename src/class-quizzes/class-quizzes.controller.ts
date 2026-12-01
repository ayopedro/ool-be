import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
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
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  ClassQuizTokenQueryDto,
  SaveClassQuizDto,
  StartClassQuizDto,
  SubmitClassQuizDto,
} from './class-quizzes.dto';
import { ClassQuizzesService } from './class-quizzes.service';

const uuid = { type: 'string', format: 'uuid' } as const;
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const integer = { type: 'integer' } as const;
const nullableInteger = { type: 'integer', nullable: true } as const;
const boolean = { type: 'boolean' } as const;
const dateTime = { type: 'string', format: 'date-time' } as const;
const nullableDateTime = { ...dateTime, nullable: true } as const;
const result = object({
  questionId: uuid,
  prompt: text,
  options: array(text),
  chosen: nullableInteger,
  correctIndex: integer,
  correct: boolean,
  explanation: nullableText,
});
const entry = object(
  {
    state: { type: 'string', enum: ['started', 'submitted'] },
    token: nullableText,
    startedAt: dateTime,
    deadline: nullableDateTime,
    questions: array(object({ id: uuid, prompt: text, options: array(text) })),
    submittedAt: dateTime,
    score: integer,
    total: integer,
    results: array(result),
  },
  [
    'token',
    'startedAt',
    'deadline',
    'questions',
    'submittedAt',
    'score',
    'total',
    'results',
  ],
);
const publicQuiz = object({
  code: text,
  title: text,
  description: nullableText,
  open: boolean,
  questionCount: integer,
  timeLimitMinutes: nullableInteger,
  closesAt: nullableDateTime,
  entry: { ...entry, nullable: true },
});
const question = object({
  id: uuid,
  prompt: text,
  options: array(text),
  correctIndex: integer,
  explanation: nullableText,
});
const adminQuiz = object({
  id: uuid,
  code: text,
  title: text,
  description: nullableText,
  status: { type: 'string', enum: ['DRAFT', 'OPEN', 'CLOSED'] },
  open: boolean,
  timeLimitMinutes: nullableInteger,
  closesAt: nullableDateTime,
  closedAt: nullableDateTime,
  openedAt: nullableDateTime,
  shuffle: boolean,
  createdAt: dateTime,
  entries: integer,
  questions: array(question),
});

@ApiTags('Quizzes')
@Controller('class-quizzes')
export class ClassQuizzesController {
  constructor(private readonly quizzes: ClassQuizzesService) {}

  @Get('by-code/:code')
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'A quiz from its link',
    description:
      'Anyone with the link. Members get their own entry; guests pass the token they were given when they started.',
  })
  @ApiEnvelope(200, publicQuiz)
  @ApiErrors(404)
  view(
    @Param('code') code: string,
    @Query() query: ClassQuizTokenQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.quizzes.view(code, request.user, query.token);
  }

  @Post('by-code/:code/start')
  @OptionalAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Start a quiz',
    description:
      'Members start (or resume) their one go. Guests give a name and email; each email gets one go.',
  })
  @ApiEnvelope(201, publicQuiz)
  @ApiErrors(400, 404, 409)
  start(
    @Param('code') code: string,
    @Body() dto: StartClassQuizDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.quizzes.start(code, dto, request.user);
  }

  @Post('by-code/:code/submit')
  @OptionalAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Hand in answers',
    description:
      'Once only. Returns the score and every question with the right answer.',
  })
  @ApiEnvelope(201, publicQuiz)
  @ApiErrors(400, 404, 409)
  submit(@Param('code') code: string, @Body() dto: SubmitClassQuizDto) {
    return this.quizzes.submit(code, dto);
  }

  @Get('mine')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Quizzes you’ve handed in',
    description:
      'Includes ones taken as a guest with the same email before you had an account.',
  })
  @ApiEnvelope(
    200,
    array(
      object({
        code: text,
        title: text,
        score: integer,
        total: integer,
        submittedAt: dateTime,
      }),
    ),
  )
  @ApiErrors(401)
  mine(@Req() request: RequestWithUser) {
    return this.quizzes.mine(request.user);
  }

  @Get()
  @AdminScopes('quizzes:manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'All quizzes',
    description: 'Requires quizzes:manage.',
  })
  @ApiEnvelope(
    200,
    array(
      object({
        id: uuid,
        code: text,
        title: text,
        status: { type: 'string', enum: ['DRAFT', 'OPEN', 'CLOSED'] },
        open: boolean,
        closesAt: nullableDateTime,
        timeLimitMinutes: nullableInteger,
        createdAt: dateTime,
        questionCount: integer,
        entries: integer,
      }),
    ),
  )
  @ApiErrors(401, 403)
  list() {
    return this.quizzes.list();
  }

  @Post()
  @AdminScopes('quizzes:manage')
  @Audit('class_quiz_create')
  @ApiOperation({
    summary: 'Create a quiz (as a draft)',
    description: 'Requires quizzes:manage.',
  })
  @ApiEnvelope(201, adminQuiz)
  @ApiErrors(400, 401, 403)
  create(@Body() dto: SaveClassQuizDto, @Req() request: RequestWithUser) {
    return this.quizzes.create(dto, request.user.id);
  }

  @Get(':id')
  @AdminScopes('quizzes:manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'A quiz with its answers',
    description: 'Requires quizzes:manage.',
  })
  @ApiEnvelope(200, adminQuiz)
  @ApiErrors(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.quizzes.get(id);
  }

  @Put(':id')
  @AdminScopes('quizzes:manage')
  @Audit('class_quiz_update')
  @ApiOperation({
    summary: 'Save a quiz',
    description:
      'Requires quizzes:manage. Once anyone has started it, questions can only be reworded.',
  })
  @ApiEnvelope(200, adminQuiz)
  @ApiErrors(400, 401, 403, 404)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveClassQuizDto,
  ) {
    return this.quizzes.update(id, dto);
  }

  @Post(':id/open')
  @AdminScopes('quizzes:manage')
  @Audit('class_quiz_open')
  @ApiOperation({ summary: 'Open a quiz so people can start it' })
  @ApiEnvelope(201, adminQuiz)
  @ApiErrors(400, 401, 403, 404)
  open(@Param('id', ParseUUIDPipe) id: string) {
    return this.quizzes.open(id);
  }

  @Post(':id/close')
  @AdminScopes('quizzes:manage')
  @Audit('class_quiz_close')
  @ApiOperation({
    summary: 'Close a quiz',
    description:
      'No one new can start; anyone mid-way has two minutes to hand in.',
  })
  @ApiEnvelope(201, adminQuiz)
  @ApiErrors(401, 403, 404)
  close(@Param('id', ParseUUIDPipe) id: string) {
    return this.quizzes.close(id);
  }

  @Post(':id/duplicate')
  @AdminScopes('quizzes:manage')
  @Audit('class_quiz_create')
  @ApiOperation({ summary: 'Copy a quiz into a new draft' })
  @ApiEnvelope(201, adminQuiz)
  @ApiErrors(401, 403, 404)
  duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: RequestWithUser,
  ) {
    return this.quizzes.duplicate(id, request.user.id);
  }

  @Delete(':id')
  @HttpCode(200)
  @AdminScopes('quizzes:manage')
  @Audit('class_quiz_delete')
  @ApiOperation({ summary: 'Delete a quiz and everyone’s answers' })
  @ApiErrors(401, 403, 404)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.quizzes.remove(id);
    return null;
  }

  @Get(':id/results')
  @AdminScopes('quizzes:manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Everyone’s scores and how each question went' })
  @ApiEnvelope(
    200,
    object({
      quiz: object({
        id: uuid,
        code: text,
        title: text,
        open: boolean,
        questionCount: integer,
      }),
      entries: array(
        object({
          id: uuid,
          name: text,
          email: nullableText,
          kind: { type: 'string', enum: ['member', 'guest'] },
          score: nullableInteger,
          total: integer,
          startedAt: dateTime,
          submittedAt: nullableDateTime,
          seconds: nullableInteger,
        }),
      ),
      questions: array(
        object({
          number: integer,
          prompt: text,
          answer: text,
          correct: integer,
          answered: integer,
        }),
      ),
    }),
  )
  @ApiErrors(401, 403, 404)
  results(@Param('id', ParseUUIDPipe) id: string) {
    return this.quizzes.results(id);
  }
}
