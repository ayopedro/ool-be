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
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  AnswerTriviaDto,
  SaveTriviaQuestionDto,
  TriviaHistoryQueryDto,
  TriviaQuestionQueryDto,
} from './trivia.dto';
import { TriviaService } from './trivia.service';

const uuid = { type: 'string', format: 'uuid' } as const;
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const integer = { type: 'integer' } as const;
const boolean = { type: 'boolean' } as const;
const difficulty = {
  type: 'string' as const,
  enum: ['EASY', 'MEDIUM', 'HARD'],
};
const stats = object({
  correct: integer,
  answered: integer,
  streak: integer,
  bestStreak: integer,
  answeredToday: boolean,
});
const today = object({
  date: text,
  question: object({
    id: uuid,
    question: text,
    options: array(text),
    difficulty,
  }),
  result: {
    ...object({
      choice: integer,
      correct: boolean,
      answerIndex: integer,
      reference: nullableText,
      church: object({ answered: integer, correct: integer }),
    }),
    nullable: true,
  },
  stats,
});
const page = (item: ReturnType<typeof object>) =>
  object({
    data: array(item),
    total: integer,
    page: integer,
    pageSize: integer,
    totalPages: integer,
  });
const adminQuestion = object({
  id: uuid,
  question: text,
  options: array(text),
  answerIndex: integer,
  reference: nullableText,
  difficulty,
  active: boolean,
});

@ApiTags('Bible trivia')
@Controller('trivia')
export class TriviaController {
  constructor(private readonly trivia: TriviaService) {}

  @Get('today')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Today’s Bible trivia question',
    description:
      'The same question for everyone each UK day. Once you’ve answered, it includes the right answer and how the church did.',
  })
  @ApiEnvelope(200, today)
  @ApiErrors(401, 404)
  today(@Req() request: RequestWithUser) {
    return this.trivia.today(request.user.id);
  }

  @Audit('trivia_answer')
  @Post('today')
  @ApiOperation({
    summary: 'Answer today’s question',
    description: 'One go per day: a second answer is refused with 409.',
  })
  @ApiEnvelope(201, today)
  @ApiErrors(400, 401, 404, 409)
  answer(@Req() request: RequestWithUser, @Body() dto: AnswerTriviaDto) {
    return this.trivia.answer(request.user.id, dto.questionId, dto.choice);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Your trivia score and streak' })
  @ApiEnvelope(200, stats)
  @ApiErrors(401)
  stats(@Req() request: RequestWithUser) {
    return this.trivia.stats(request.user.id);
  }

  @Get('me/answers')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Questions you’ve answered, newest first' })
  @ApiEnvelope(
    200,
    page(
      object({
        date: text,
        choice: integer,
        correct: boolean,
        question: text,
        options: array(text),
        answerIndex: integer,
        reference: nullableText,
      }),
    ),
  )
  @ApiErrors(400, 401)
  history(
    @Req() request: RequestWithUser,
    @Query() query: TriviaHistoryQueryDto,
  ) {
    return this.trivia.history(request.user.id, query.page);
  }

  @Get('questions')
  @AdminScopes('trivia:manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The question bank',
    description: 'Requires trivia:manage.',
  })
  @ApiEnvelope(
    200,
    object({
      ...page(
        object({
          ...adminQuestion.properties,
          timesAsked: integer,
          answers: integer,
        }),
      ).properties,
      bank: object({ active: integer, retired: integer, daysAsked: integer }),
    }),
  )
  @ApiErrors(400, 401, 403)
  questions(@Query() query: TriviaQuestionQueryDto) {
    return this.trivia.questions(query);
  }

  @Post('questions')
  @AdminScopes('trivia:manage')
  @Audit('trivia_question_create')
  @ApiOperation({
    summary: 'Add a question',
    description: 'Requires trivia:manage.',
  })
  @ApiEnvelope(201, adminQuestion)
  @ApiErrors(400, 401, 403)
  create(@Body() dto: SaveTriviaQuestionDto) {
    return this.trivia.createQuestion(dto);
  }

  @Put('questions/:id')
  @AdminScopes('trivia:manage')
  @Audit('trivia_question_update')
  @ApiOperation({
    summary: 'Edit or retire a question',
    description:
      'Requires trivia:manage. Once answered, the right option can’t change.',
  })
  @ApiEnvelope(200, adminQuestion)
  @ApiErrors(400, 401, 403, 404)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveTriviaQuestionDto,
  ) {
    return this.trivia.updateQuestion(id, dto);
  }
}
