import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';
import { addDays, ukNow } from '../common/uk-time';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type {
  SaveTriviaQuestionDto,
  TriviaQuestionQueryDto,
} from './trivia.dto';

const QUESTION = {
  id: true,
  question: true,
  options: true,
  answerIndex: true,
  reference: true,
  difficulty: true,
} as const;

type Question = Prisma.TriviaQuestionGetPayload<{ select: typeof QUESTION }>;

function isUniqueClash(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

/**
 * The current streak (consecutive days up to today, or up to yesterday if today isn't answered
 * yet) and the best streak, from the dates someone answered on.
 */
export function streaks(dates: string[], today: string) {
  const days = [...new Set(dates)].sort();
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const day of days) {
    run = previous && addDays(previous, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  const last = days[days.length - 1];
  const current = last === today || last === addDays(today, -1) ? run : 0;
  return { current, best };
}

/**
 * Daily Bible trivia: the whole church gets the same question each UK day, everyone answers it
 * once, and keeps a score and a streak.
 */
@Injectable()
export class TriviaService {
  constructor(private readonly prisma: PrismaService) {}

  /** The day's question, picked the first time anyone asks for it. */
  private async questionFor(date: string): Promise<Question> {
    const existing = await this.prisma.triviaDay.findUnique({
      where: { date },
      select: { question: { select: QUESTION } },
    });
    if (existing) return existing.question;
    const question = await this.pick();
    try {
      await this.prisma.triviaDay.create({
        data: { date, questionId: question.id },
      });
      return question;
    } catch (error) {
      // Someone else picked it at the same moment: use theirs.
      if (!isUniqueClash(error)) throw error;
      const day = await this.prisma.triviaDay.findUniqueOrThrow({
        where: { date },
        select: { question: { select: QUESTION } },
      });
      return day.question;
    }
  }

  /** A random question that hasn't been used yet; once all have, the one used longest ago. */
  private async pick(): Promise<Question> {
    const fresh: Prisma.TriviaQuestionWhereInput = {
      active: true,
      days: { none: {} },
    };
    const count = await this.prisma.triviaQuestion.count({ where: fresh });
    if (count) {
      const [question] = await this.prisma.triviaQuestion.findMany({
        where: fresh,
        select: QUESTION,
        orderBy: { id: 'asc' },
        skip: Math.floor(Math.random() * count),
        take: 1,
      });
      if (question) return question;
    }
    const used = await this.prisma.triviaDay.findFirst({
      where: { question: { active: true } },
      orderBy: { date: 'asc' },
      select: { question: { select: QUESTION } },
    });
    if (!used) throw new NotFoundException('There are no trivia questions yet');
    return used.question;
  }

  async stats(userId: string, today = ukNow().date) {
    const answers = await this.prisma.triviaAnswer.findMany({
      where: { userId },
      select: { date: true, correct: true },
    });
    const streak = streaks(
      answers.map((answer) => answer.date),
      today,
    );
    return {
      correct: answers.filter((answer) => answer.correct).length,
      answered: answers.length,
      streak: streak.current,
      bestStreak: streak.best,
      answeredToday: answers.some((answer) => answer.date === today),
    };
  }

  /** How the church did on a day's question. */
  private async church(date: string) {
    const [answered, correct] = await Promise.all([
      this.prisma.triviaAnswer.count({ where: { date } }),
      this.prisma.triviaAnswer.count({ where: { date, correct: true } }),
    ]);
    return { answered, correct };
  }

  /** Today's question; once answered, with the right answer and how everyone did. */
  async today(userId: string, now = new Date()) {
    const date = ukNow(now).date;
    const question = await this.questionFor(date);
    const answer = await this.prisma.triviaAnswer.findUnique({
      where: { userId_date: { userId, date } },
      select: { choice: true, correct: true },
    });
    return {
      date,
      question: {
        id: question.id,
        question: question.question,
        options: question.options,
        difficulty: question.difficulty,
      },
      result: answer
        ? {
            choice: answer.choice,
            correct: answer.correct,
            answerIndex: question.answerIndex,
            reference: question.reference,
            church: await this.church(date),
          }
        : null,
      stats: await this.stats(userId, date),
    };
  }

  /** Answer today's question. There's one go: a second answer is refused. */
  async answer(
    userId: string,
    questionId: string,
    choice: number,
    now = new Date(),
  ) {
    const date = ukNow(now).date;
    const question = await this.questionFor(date);
    if (question.id !== questionId)
      throw new ConflictException(
        'That question has closed. Today’s question is ready.',
      );
    if (choice < 0 || choice >= question.options.length)
      throw new BadRequestException('Choose one of the options');
    try {
      await this.prisma.triviaAnswer.create({
        data: {
          userId,
          date,
          questionId,
          choice,
          correct: choice === question.answerIndex,
        },
      });
    } catch (error) {
      if (isUniqueClash(error))
        throw new ConflictException(
          'You’ve already answered today’s question.',
        );
      throw error;
    }
    return this.today(userId, now);
  }

  /** The questions someone has answered, newest first. */
  async history(userId: string, page = 1) {
    const pageSize = DEFAULT_PAGE_SIZE;
    const [total, answers] = await Promise.all([
      this.prisma.triviaAnswer.count({ where: { userId } }),
      this.prisma.triviaAnswer.findMany({
        where: { userId },
        orderBy: { date: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          date: true,
          choice: true,
          correct: true,
          question: {
            select: {
              question: true,
              options: true,
              answerIndex: true,
              reference: true,
            },
          },
        },
      }),
    ]);
    return {
      data: answers.map(({ question, ...answer }) => ({
        ...answer,
        ...question,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  // Admin: review and edit the question bank.

  async questions(query: TriviaQuestionQueryDto) {
    const page = query.page ?? 1;
    const pageSize = DEFAULT_PAGE_SIZE;
    const search = query.search?.trim();
    const where: Prisma.TriviaQuestionWhereInput = {
      ...(query.difficulty ? { difficulty: query.difficulty } : {}),
      ...(query.active === undefined ? {} : { active: query.active }),
      ...(search
        ? {
            OR: [
              { question: { contains: search, mode: 'insensitive' } },
              { reference: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, data, counts] = await Promise.all([
      this.prisma.triviaQuestion.count({ where }),
      this.prisma.triviaQuestion.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          ...QUESTION,
          active: true,
          _count: { select: { days: true, answers: true } },
        },
      }),
      this.prisma.triviaQuestion.groupBy({
        by: ['active'],
        _count: { _all: true },
      }),
    ]);
    const used = await this.prisma.triviaDay.count();
    return {
      data: data.map(({ _count, ...question }) => ({
        ...question,
        timesAsked: _count.days,
        answers: _count.answers,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      bank: {
        active: counts.find((row) => row.active)?._count._all ?? 0,
        retired: counts.find((row) => !row.active)?._count._all ?? 0,
        daysAsked: used,
      },
    };
  }

  private checkQuestion(dto: SaveTriviaQuestionDto) {
    const options = dto.options.map((option) => option.trim());
    if (new Set(options.map((option) => option.toLowerCase())).size !== 4)
      throw new BadRequestException('Give four different options');
    if (dto.answerIndex < 0 || dto.answerIndex > 3)
      throw new BadRequestException('Choose which option is right');
    return {
      question: dto.question.trim(),
      options,
      answerIndex: dto.answerIndex,
      reference: dto.reference?.trim() || null,
      difficulty: dto.difficulty,
      active: dto.active ?? true,
    };
  }

  createQuestion(dto: SaveTriviaQuestionDto) {
    return this.prisma.triviaQuestion.create({
      data: this.checkQuestion(dto),
      select: { ...QUESTION, active: true },
    });
  }

  /**
   * Edits a question. Once anyone has answered it, the right option can't move, so past scores
   * stay true: fix the wording instead, or retire it and add a new one.
   */
  async updateQuestion(id: string, dto: SaveTriviaQuestionDto) {
    const current = await this.prisma.triviaQuestion.findUnique({
      where: { id },
      select: { answerIndex: true, _count: { select: { answers: true } } },
    });
    if (!current) throw new NotFoundException('Question not found');
    const data = this.checkQuestion(dto);
    if (current._count.answers && data.answerIndex !== current.answerIndex)
      throw new BadRequestException(
        'People have already answered this question, so the right option can’t change. Retire it and add a new one instead.',
      );
    return this.prisma.triviaQuestion.update({
      where: { id },
      data,
      select: { ...QUESTION, active: true },
    });
  }
}
