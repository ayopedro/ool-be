import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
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
import { ApiErrors } from '../common/swagger-responses';
import { QuizAttemptDto, SaveQuizDto } from './quiz.dto';
import { QuizService } from './quiz.service';

@ApiTags('Sunday school quizzes')
@Controller('sunday-school-quiz')
export class QuizController {
  constructor(@Inject(QuizService) private readonly quizzes: QuizService) {}

  @Get('summary')
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Lessons with quizzes',
    description: 'Signed-in members also get their best score per lesson.',
  })
  summary(@Req() request: AuthenticatedRequest) {
    return this.quizzes.summary(request.user);
  }

  @Get('lessons/:lessonId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Quiz questions (without answers) and your previous results',
  })
  @ApiErrors(401, 404)
  quiz(
    @Req() request: RequestWithUser,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ) {
    return this.quizzes.forMember(request.user, lessonId);
  }

  @Post('lessons/:lessonId/attempts')
  @ApiOperation({
    summary: 'Submit answers. They are graded and your score is saved.',
  })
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
  @ApiErrors(401, 403, 404)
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
  @ApiErrors(401, 403, 404)
  results(@Param('lessonId', ParseUUIDPipe) lessonId: string) {
    return this.quizzes.results(lessonId);
  }
}
