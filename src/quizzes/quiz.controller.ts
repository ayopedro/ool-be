import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AuthenticatedRequest,
  RequestWithUser,
} from '../auth/authenticated-request';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { QuizAttemptDto, SaveQuizDto } from './quiz.dto';
import { QuizService } from './quiz.service';

const uuid = { type: 'string', format: 'uuid' } as const;
const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const dateTime = { type: 'string', format: 'date-time' } as const;
const lesson = object({ id: uuid, title: { type: 'string', nullable: true } });
const score = object({ score: integer, total: integer, createdAt: dateTime });
const nullableScore = { ...score, nullable: true };
const adminQuestion = object({
  id: uuid,
  prompt: text,
  options: array(text),
  correctIndex: integer,
  explanation: { type: 'string', nullable: true },
});
const adminQuiz = object({ lesson, questions: array(adminQuestion) });

@ApiTags('Sunday school quizzes')
@Controller('sunday-school-quiz')
export class QuizController {
  constructor(private readonly quizzes: QuizService) {}

  @Get('summary')
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Lessons with quizzes',
    description: 'Signed-in members also get their best score per lesson.',
  })
  @ApiEnvelope(
    200,
    array(
      object({
        lessonId: uuid,
        questionCount: integer,
        myBest: {
          ...nullableScore,
          description: 'Null when signed out or not yet attempted.',
        },
      }),
    ),
  )
  @ApiErrors(401)
  summary(@Req() request: AuthenticatedRequest) {
    return this.quizzes.summary(request.user);
  }

  @Get('lessons/:lessonId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Quiz questions (without answers) and your previous results',
  })
  @ApiEnvelope(
    200,
    object({
      lesson,
      questions: array(
        object({ id: uuid, prompt: text, options: array(text) }),
      ),
      attempts: object({
        count: integer,
        best: nullableScore,
        last: nullableScore,
      }),
    }),
  )
  @ApiErrors(400, 401, 404)
  quiz(
    @Req() request: RequestWithUser,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ) {
    return this.quizzes.forMember(request.user, lessonId);
  }

  @Audit('lesson_quiz_attempt')
  @Post('lessons/:lessonId/attempts')
  @ApiOperation({
    summary: 'Submit answers. They are graded and your score is saved.',
  })
  @ApiEnvelope(
    201,
    object({
      score: integer,
      total: integer,
      results: array(
        object({
          questionId: uuid,
          chosen: integer,
          correctIndex: integer,
          correct: { type: 'boolean' },
          explanation: { type: 'string', nullable: true },
        }),
      ),
    }),
  )
  @ApiErrors(400, 401, 404)
  attempt(
    @Req() request: RequestWithUser,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: QuizAttemptDto,
  ) {
    return this.quizzes.attempt(request.user, lessonId, dto);
  }

  @Get('lessons/:lessonId/admin')
  @Header('Cache-Control', 'no-store')
  @AdminScopes('manuals:manage')
  @ApiOperation({
    summary: 'Quiz questions with answers',
    description: 'Requires manuals:manage.',
  })
  @ApiEnvelope(200, adminQuiz)
  @ApiErrors(400, 401, 403, 404)
  adminQuiz(@Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.quizzes.forAdmin(lessonId);
  }

  @Put('lessons/:lessonId')
  @Audit('quiz_update')
  @AdminScopes('manuals:manage')
  @ApiOperation({
    summary: 'Replace the quiz for a lesson',
    description: 'Requires manuals:manage.',
  })
  @ApiEnvelope(200, adminQuiz)
  @ApiErrors(400, 401, 403, 404)
  save(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: SaveQuizDto,
  ) {
    return this.quizzes.save(lessonId, dto);
  }

  @Get('lessons/:lessonId/results')
  @Header('Cache-Control', 'no-store')
  @AdminScopes('manuals:manage')
  @ApiOperation({
    summary: 'Member scores for a lesson',
    description: 'Requires manuals:manage.',
  })
  @ApiEnvelope(
    200,
    array(
      object({
        name: text,
        best: object({ score: integer, total: integer }),
        attempts: integer,
        lastAttemptAt: dateTime,
      }),
    ),
  )
  @ApiErrors(400, 401, 403, 404)
  results(@Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.quizzes.results(lessonId);
  }
}
