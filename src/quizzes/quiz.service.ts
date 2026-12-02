import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { bestAttempt, gradeAnswers, questionProblems } from './quiz-grading';
import type { QuizAttemptDto, SaveQuizDto } from './quiz.dto';

const attemptSummary = { score: true, total: true, createdAt: true } as const;

@Injectable()
export class QuizService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The lesson a quiz belongs to. Lessons now live in the content editor, so this only knows the
   * title of lessons from before the move; the page shows the title itself.
   */
  private async lesson(lessonId: string) {
    const legacy = await this.prisma.manualLesson.findFirst({
      where: { id: lessonId },
      select: { title: true },
    });
    return { id: lessonId, title: legacy?.title ?? null };
  }

  private questions(lessonId: string) {
    return this.prisma.quizQuestion.findMany({
      where: { lessonId },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        prompt: true,
        options: true,
        correctIndex: true,
        explanation: true,
      },
    });
  }

  /** Which lessons have quizzes, with the signed-in member's best score for each. */
  async summary(user?: AuthenticatedUser) {
    const counts = await this.prisma.quizQuestion.groupBy({
      by: ['lessonId'],
      _count: { _all: true },
    });
    const attempts = user
      ? await this.prisma.quizAttempt.findMany({
          where: { userId: user.id },
          select: { lessonId: true, ...attemptSummary },
        })
      : [];
    return counts.map((row) => {
      const best = bestAttempt(
        attempts.filter((attempt) => attempt.lessonId === row.lessonId),
      );
      return {
        lessonId: row.lessonId,
        questionCount: row._count._all,
        myBest: best
          ? { score: best.score, total: best.total, createdAt: best.createdAt }
          : null,
      };
    });
  }

  /** Questions without answers, plus the member's previous results. */
  async forMember(user: AuthenticatedUser, lessonId: string) {
    const lesson = await this.lesson(lessonId);
    const [questions, attempts] = await Promise.all([
      this.questions(lessonId),
      this.prisma.quizAttempt.findMany({
        where: { lessonId, userId: user.id },
        orderBy: { createdAt: 'desc' },
        select: attemptSummary,
      }),
    ]);
    const best = bestAttempt(attempts);
    return {
      lesson,
      questions: questions.map(({ id, prompt, options }) => ({
        id,
        prompt,
        options,
      })),
      attempts: {
        count: attempts.length,
        best: best ?? null,
        last: attempts[0] ?? null,
      },
    };
  }

  async attempt(
    user: AuthenticatedUser,
    lessonId: string,
    dto: QuizAttemptDto,
  ) {
    await this.lesson(lessonId);
    const questions = await this.questions(lessonId);
    if (!questions.length)
      throw new NotFoundException('This lesson has no quiz yet');
    const graded = gradeAnswers(questions, dto.answers);
    if (!graded)
      throw new BadRequestException('Answer every question before submitting');
    await this.prisma.quizAttempt.create({
      data: {
        lessonId,
        userId: user.id,
        score: graded.score,
        total: graded.total,
        answers: dto.answers,
      },
    });
    return graded;
  }

  async forAdmin(lessonId: string) {
    const lesson = await this.lesson(lessonId);
    return { lesson, questions: await this.questions(lessonId) };
  }

  async save(lessonId: string, dto: SaveQuizDto) {
    await this.lesson(lessonId);
    const problems = questionProblems(dto.questions);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    await this.prisma.$transaction([
      this.prisma.quizQuestion.deleteMany({ where: { lessonId } }),
      this.prisma.quizQuestion.createMany({
        data: dto.questions.map((question, position) => ({
          lessonId,
          position,
          prompt: question.prompt.trim(),
          options: question.options.map((option) => option.trim()),
          correctIndex: question.correctIndex,
          explanation: question.explanation?.trim() || null,
        })),
      }),
    ]);
    return this.forAdmin(lessonId);
  }

  /** Each member's best score, attempt count and latest attempt for a lesson. */
  async results(lessonId: string) {
    await this.lesson(lessonId);
    const attempts = await this.prisma.quizAttempt.findMany({
      where: { lessonId },
      orderBy: { createdAt: 'desc' },
      select: {
        ...attemptSummary,
        userId: true,
        user: {
          select: {
            email: true,
            member: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    const byUser = new Map<string, typeof attempts>();
    for (const attempt of attempts)
      byUser.set(attempt.userId, [
        ...(byUser.get(attempt.userId) ?? []),
        attempt,
      ]);
    return [...byUser.values()]
      .map((list) => {
        const best = bestAttempt(list)!;
        const member = list[0].user.member;
        return {
          name: member
            ? `${member.firstName} ${member.lastName}`
            : list[0].user.email,
          best: { score: best.score, total: best.total },
          attempts: list.length,
          lastAttemptAt: list[0].createdAt,
        };
      })
      .sort(
        (a, b) =>
          b.best.score / b.best.total - a.best.score / a.best.total ||
          a.name.localeCompare(b.name),
      );
  }
}
