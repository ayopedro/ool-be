import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes, randomInt } from 'node:crypto';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { questionProblems } from '../quizzes/quiz-grading';
import {
  buildLayout,
  canSubmit,
  deadline,
  displayQuestions,
  gradeEntry,
  isOpen,
  readAnswers,
  readLayout,
  storeAnswers,
} from './class-quiz-layout';
import type { QuizQuestionRow } from './class-quiz-layout';
import type {
  SaveClassQuizDto,
  StartClassQuizDto,
  SubmitClassQuizDto,
} from './class-quizzes.dto';

/** Letters and digits that can't be mistaken for each other when read aloud or off a screen. */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function newCode(length = 6) {
  return Array.from(
    { length },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('');
}

function isUniqueClash(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

const QUESTION_SELECT = {
  id: true,
  prompt: true,
  options: true,
  correctIndex: true,
  explanation: true,
} as const;

const QUIZ_SELECT = {
  id: true,
  code: true,
  title: true,
  description: true,
  status: true,
  timeLimitMinutes: true,
  closesAt: true,
  closedAt: true,
  shuffle: true,
  questions: { orderBy: { position: 'asc' }, select: QUESTION_SELECT },
} as const;

type Quiz = Prisma.ClassQuizGetPayload<{ select: typeof QUIZ_SELECT }>;
type Entry = Prisma.ClassQuizEntryGetPayload<object>;

/**
 * Standalone multiple-choice quizzes shared by link. Members and guests (name and email) each
 * get one go; the score and the right answers show as soon as they submit.
 */
@Injectable()
export class ClassQuizzesService {
  constructor(private readonly prisma: PrismaService) {}

  // Taking a quiz

  private async byCode(code: string) {
    const quiz = await this.prisma.classQuiz.findUnique({
      where: { code: code.toLowerCase() },
      select: QUIZ_SELECT,
    });
    if (!quiz || quiz.status === 'DRAFT')
      throw new NotFoundException('Quiz not found');
    return quiz;
  }

  /**
   * Guest entries made with a member's verified email become theirs, so results from before they
   * had an account follow them. Never throws.
   */
  async linkGuestEntries(user: AuthenticatedUser) {
    if (!user.emailVerified || !user.email) return;
    const email = user.email.toLowerCase();
    try {
      const guest = await this.prisma.classQuizEntry.findMany({
        where: { guestEmail: email, userId: null },
        select: { id: true, quizId: true },
      });
      if (!guest.length) return;
      const taken = new Set(
        (
          await this.prisma.classQuizEntry.findMany({
            where: {
              userId: user.id,
              quizId: { in: guest.map((entry) => entry.quizId) },
            },
            select: { quizId: true },
          })
        ).map((entry) => entry.quizId),
      );
      const ids = guest
        .filter((entry) => !taken.has(entry.quizId))
        .map((entry) => entry.id);
      if (ids.length)
        await this.prisma.classQuizEntry.updateMany({
          where: { id: { in: ids }, userId: null },
          data: { userId: user.id },
        });
    } catch {
      // Linking is a convenience; the quiz still works without it.
    }
  }

  private entryView(quiz: Quiz, entry: Entry, includeToken: boolean) {
    const layout = readLayout(entry.layout);
    if (entry.submittedAt) {
      const graded = gradeEntry(
        quiz.questions,
        layout,
        readAnswers(entry.answers),
      );
      return {
        state: 'submitted' as const,
        submittedAt: entry.submittedAt,
        score: entry.score ?? graded.score,
        total: entry.total,
        results: graded.results,
      };
    }
    return {
      state: 'started' as const,
      token: includeToken ? entry.token : null,
      startedAt: entry.startedAt,
      deadline: deadline(quiz, entry.startedAt),
      questions: displayQuestions(quiz.questions, layout),
    };
  }

  private summary(quiz: Quiz, now = new Date()) {
    return {
      code: quiz.code,
      title: quiz.title,
      description: quiz.description,
      open: isOpen(quiz, now),
      questionCount: quiz.questions.length,
      timeLimitMinutes: quiz.timeLimitMinutes,
      closesAt: quiz.closesAt,
    };
  }

  /** The quiz's cover page, with the viewer's own entry if they have one. */
  async view(code: string, user?: AuthenticatedUser, token?: string) {
    const quiz = await this.byCode(code);
    if (user) await this.linkGuestEntries(user);
    const entry = user
      ? await this.prisma.classQuizEntry.findUnique({
          where: { quizId_userId: { quizId: quiz.id, userId: user.id } },
        })
      : token
        ? await this.prisma.classQuizEntry.findFirst({
            where: { quizId: quiz.id, token },
          })
        : null;
    return {
      ...this.summary(quiz),
      entry: entry ? this.entryView(quiz, entry, true) : null,
    };
  }

  /**
   * Starts (or resumes) someone's go. Members are known by their account; guests by name and
   * email, one go per email.
   */
  async start(
    code: string,
    dto: StartClassQuizDto,
    user?: AuthenticatedUser,
    now = new Date(),
  ) {
    const quiz = await this.byCode(code);
    if (user) {
      await this.linkGuestEntries(user);
      const existing = await this.prisma.classQuizEntry.findUnique({
        where: { quizId_userId: { quizId: quiz.id, userId: user.id } },
      });
      if (existing)
        return {
          ...this.summary(quiz, now),
          entry: this.entryView(quiz, existing, true),
        };
    } else if (!dto.name?.trim() || !dto.email) {
      throw new BadRequestException(
        'Give your name and email address to start',
      );
    } else {
      const existing = await this.prisma.classQuizEntry.findUnique({
        where: {
          quizId_guestEmail: { quizId: quiz.id, guestEmail: dto.email },
        },
        select: { id: true },
      });
      if (existing)
        throw new ConflictException(
          'This email address has already been used for this quiz.',
        );
    }
    if (!isOpen(quiz, now))
      throw new ConflictException('This quiz isn’t open at the moment.');
    if (!quiz.questions.length)
      throw new ConflictException('This quiz has no questions yet.');
    try {
      const entry = await this.prisma.classQuizEntry.create({
        data: {
          quizId: quiz.id,
          ...(user
            ? { userId: user.id }
            : { guestName: dto.name!.trim(), guestEmail: dto.email }),
          token: randomBytes(24).toString('base64url'),
          layout: buildLayout(quiz.questions, quiz.shuffle),
          total: quiz.questions.length,
          startedAt: now,
        },
      });
      return {
        ...this.summary(quiz, now),
        entry: this.entryView(quiz, entry, true),
      };
    } catch (error) {
      if (!isUniqueClash(error)) throw error;
      if (!user)
        throw new ConflictException(
          'This email address has already been used for this quiz.',
        );
      // Started in two tabs at once: carry on with the first.
      const entry = await this.prisma.classQuizEntry.findUniqueOrThrow({
        where: { quizId_userId: { quizId: quiz.id, userId: user.id } },
      });
      return {
        ...this.summary(quiz, now),
        entry: this.entryView(quiz, entry, true),
      };
    }
  }

  /** Hands in someone's answers. Once only; the result comes straight back. */
  async submit(code: string, dto: SubmitClassQuizDto, now = new Date()) {
    const quiz = await this.prisma.classQuiz.findUnique({
      where: { code: code.toLowerCase() },
      select: QUIZ_SELECT,
    });
    if (!quiz) throw new NotFoundException('Quiz not found');
    const entry = await this.prisma.classQuizEntry.findFirst({
      where: { quizId: quiz.id, token: dto.token },
    });
    if (!entry)
      throw new NotFoundException(
        'We couldn’t find your quiz. Start again from the link.',
      );
    if (entry.submittedAt)
      throw new ConflictException('You’ve already handed in this quiz.');
    if (!canSubmit(quiz, entry.startedAt, now))
      throw new ConflictException('Time’s up: this quiz has closed.');
    const layout = readLayout(entry.layout);
    const answers = storeAnswers(layout, dto.answers);
    if (!answers)
      throw new BadRequestException('Some answers don’t match the quiz');
    const graded = gradeEntry(quiz.questions, layout, answers);
    const saved = await this.prisma.classQuizEntry.updateMany({
      where: { id: entry.id, submittedAt: null },
      data: {
        answers,
        score: graded.score,
        submittedAt: now,
      },
    });
    if (!saved.count)
      throw new ConflictException('You’ve already handed in this quiz.');
    return {
      ...this.summary(quiz, now),
      entry: {
        state: 'submitted' as const,
        submittedAt: now,
        score: graded.score,
        total: graded.total,
        results: graded.results,
      },
    };
  }

  /** The quizzes a member has handed in, including ones they took as a guest before joining. */
  async mine(user: AuthenticatedUser) {
    await this.linkGuestEntries(user);
    const entries = await this.prisma.classQuizEntry.findMany({
      where: { userId: user.id, submittedAt: { not: null } },
      orderBy: { submittedAt: 'desc' },
      take: 50,
      select: {
        score: true,
        total: true,
        submittedAt: true,
        quiz: { select: { code: true, title: true } },
      },
    });
    return entries.map((entry) => ({
      code: entry.quiz.code,
      title: entry.quiz.title,
      score: entry.score ?? 0,
      total: entry.total,
      submittedAt: entry.submittedAt,
    }));
  }

  // Running quizzes (admin)

  async list() {
    const quizzes = await this.prisma.classQuiz.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        closesAt: true,
        timeLimitMinutes: true,
        createdAt: true,
        _count: { select: { questions: true } },
      },
    });
    const submitted = await this.prisma.classQuizEntry.groupBy({
      by: ['quizId'],
      where: { submittedAt: { not: null } },
      _count: { _all: true },
    });
    const counts = new Map(
      submitted.map((row) => [row.quizId, row._count._all]),
    );
    return quizzes.map(({ _count, ...quiz }) => ({
      ...quiz,
      open: isOpen(quiz),
      questionCount: _count.questions,
      entries: counts.get(quiz.id) ?? 0,
    }));
  }

  private async find(id: string) {
    const quiz = await this.prisma.classQuiz.findUnique({
      where: { id },
      select: {
        ...QUIZ_SELECT,
        openedAt: true,
        createdAt: true,
        _count: { select: { entries: true } },
      },
    });
    if (!quiz) throw new NotFoundException('Quiz not found');
    return quiz;
  }

  async get(id: string) {
    const { _count, ...quiz } = await this.find(id);
    return { ...quiz, open: isOpen(quiz), entries: _count.entries };
  }

  private checkQuestions(dto: SaveClassQuizDto) {
    const questions = dto.questions.map((question) => ({
      prompt: question.prompt.trim(),
      options: question.options.map((option) => option.trim()),
      correctIndex: question.correctIndex,
      explanation: question.explanation?.trim() || null,
    }));
    const problems = questionProblems(questions);
    if (problems.length) throw new BadRequestException(problems[0]);
    return questions;
  }

  private settings(dto: SaveClassQuizDto) {
    return {
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      timeLimitMinutes: dto.timeLimitMinutes ?? null,
      closesAt: dto.closesAt ? new Date(dto.closesAt) : null,
      shuffle: dto.shuffle ?? true,
    };
  }

  async create(dto: SaveClassQuizDto, userId: string) {
    const questions = this.checkQuestions(dto);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const quiz = await this.prisma.classQuiz.create({
          data: {
            ...this.settings(dto),
            code: newCode(),
            createdByUserId: userId,
            questions: {
              create: questions.map((question, position) => ({
                ...question,
                position,
              })),
            },
          },
          select: { id: true },
        });
        return this.get(quiz.id);
      } catch (error) {
        if (!isUniqueClash(error)) throw error;
      }
    }
    throw new ConflictException(
      'Could not make a link for the quiz. Try again.',
    );
  }

  /**
   * Saves a quiz. Once anyone has started it, the questions can only be reworded: the number of
   * questions and options and the right answers stay as they were, so everyone is marked the same.
   */
  async update(id: string, dto: SaveClassQuizDto) {
    const current = await this.find(id);
    const questions = this.checkQuestions(dto);
    if (current._count.entries) {
      const sameShape =
        questions.length === current.questions.length &&
        questions.every(
          (question, index) =>
            question.options.length ===
              current.questions[index].options.length &&
            question.correctIndex === current.questions[index].correctIndex,
        );
      if (!sameShape)
        throw new BadRequestException(
          'People have already started this quiz, so you can only reword it. Duplicate it to make bigger changes.',
        );
      await this.prisma.$transaction([
        this.prisma.classQuiz.update({
          where: { id },
          data: this.settings(dto),
        }),
        ...questions.map((question, index) =>
          this.prisma.classQuizQuestion.update({
            where: { id: current.questions[index].id },
            data: {
              prompt: question.prompt,
              options: question.options,
              explanation: question.explanation,
            },
          }),
        ),
      ]);
      return this.get(id);
    }
    await this.prisma.$transaction([
      this.prisma.classQuiz.update({ where: { id }, data: this.settings(dto) }),
      this.prisma.classQuizQuestion.deleteMany({ where: { quizId: id } }),
      this.prisma.classQuizQuestion.createMany({
        data: questions.map((question, position) => ({
          ...question,
          position,
          quizId: id,
        })),
      }),
    ]);
    return this.get(id);
  }

  async open(id: string, now = new Date()) {
    const quiz = await this.find(id);
    if (!quiz.questions.length)
      throw new BadRequestException('Add at least one question first');
    await this.prisma.classQuiz.update({
      where: { id },
      data: {
        status: 'OPEN',
        openedAt: now,
        closedAt: null,
        // A closing time already past would shut it straight away.
        ...(quiz.closesAt && quiz.closesAt <= now ? { closesAt: null } : {}),
      },
    });
    return this.get(id);
  }

  async close(id: string, now = new Date()) {
    await this.find(id);
    await this.prisma.classQuiz.update({
      where: { id },
      data: { status: 'CLOSED', closedAt: now },
    });
    return this.get(id);
  }

  async duplicate(id: string, userId: string) {
    const quiz = await this.find(id);
    return this.create(
      {
        title: `${quiz.title} (copy)`.slice(0, 120),
        description: quiz.description,
        timeLimitMinutes: quiz.timeLimitMinutes,
        closesAt: null,
        shuffle: quiz.shuffle,
        questions: quiz.questions.map(({ id: _id, ...question }) => question),
      },
      userId,
    );
  }

  async remove(id: string) {
    await this.find(id);
    await this.prisma.classQuiz.delete({ where: { id } });
  }

  /** Everyone's scores, and how each question went. */
  async results(id: string) {
    const quiz = await this.find(id);
    const entries = await this.prisma.classQuizEntry.findMany({
      where: { quizId: id },
      orderBy: [{ score: 'desc' }, { submittedAt: 'asc' }],
      select: {
        id: true,
        guestName: true,
        guestEmail: true,
        startedAt: true,
        submittedAt: true,
        score: true,
        total: true,
        answers: true,
        user: {
          select: {
            email: true,
            member: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    const done = entries.filter((entry) => entry.submittedAt);
    const questions = quiz.questions.map((question: QuizQuestionRow, index) => {
      const answered = done.map(
        (entry) =>
          readAnswers(entry.answers).find(
            (answer) => answer.questionId === question.id,
          )?.choice ?? null,
      );
      return {
        number: index + 1,
        prompt: question.prompt,
        answer: question.options[question.correctIndex],
        correct: answered.filter((choice) => choice === question.correctIndex)
          .length,
        answered: done.length,
      };
    });
    return {
      quiz: {
        id: quiz.id,
        code: quiz.code,
        title: quiz.title,
        open: isOpen(quiz),
        questionCount: quiz.questions.length,
      },
      entries: entries.map((entry) => {
        const name = entry.user?.member
          ? `${entry.user.member.firstName} ${entry.user.member.lastName}`
          : (entry.guestName ?? 'Guest');
        return {
          id: entry.id,
          name,
          email: entry.user?.email ?? entry.guestEmail,
          kind: entry.user ? ('member' as const) : ('guest' as const),
          score: entry.score,
          total: entry.total,
          startedAt: entry.startedAt,
          submittedAt: entry.submittedAt,
          seconds: entry.submittedAt
            ? Math.round(
                (entry.submittedAt.getTime() - entry.startedAt.getTime()) /
                  1000,
              )
            : null,
        };
      }),
      questions,
    };
  }
}
