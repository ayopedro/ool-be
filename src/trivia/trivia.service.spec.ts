import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { TriviaService, streaks } from './trivia.service';

const question = {
  id: '00000000-0000-4000-8000-000000000001',
  question: 'Who built the ark?',
  options: ['Moses', 'Noah', 'Abraham', 'David'],
  answerIndex: 1,
  reference: 'Genesis 6:14',
  difficulty: 'EASY',
};

function setup({ day = question as unknown, answer = null as unknown } = {}) {
  const prisma = {
    triviaDay: {
      findUnique: vi.fn().mockResolvedValue(day ? { question: day } : null),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ question }),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
    },
    triviaQuestion: {
      count: vi.fn().mockResolvedValue(3),
      findMany: vi.fn().mockResolvedValue([question]),
    },
    triviaAnswer: {
      findUnique: vi.fn().mockResolvedValue(answer),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockResolvedValue({}),
    },
  };
  return {
    prisma,
    trivia: new TriviaService(prisma as unknown as PrismaService),
  };
}

// 23:30 UTC on 5 July is 00:30 on 6 July in the UK (BST).
const lateSummerNight = new Date('2026-07-05T23:30:00Z');

describe('streaks', () => {
  it('counts consecutive days up to today or yesterday', () => {
    expect(
      streaks(['2026-12-01', '2026-12-02', '2026-12-03'], '2026-12-03'),
    ).toEqual({ current: 3, best: 3 });
    expect(streaks(['2026-12-02', '2026-12-03'], '2026-12-04')).toEqual({
      current: 2,
      best: 2,
    });
  });

  it('resets after a missed day but remembers the best run', () => {
    expect(
      streaks(
        ['2026-11-01', '2026-11-02', '2026-11-03', '2026-12-01', '2026-12-02'],
        '2026-12-02',
      ),
    ).toEqual({ current: 2, best: 3 });
    expect(streaks(['2026-11-01'], '2026-12-02')).toEqual({
      current: 0,
      best: 1,
    });
    expect(streaks([], '2026-12-02')).toEqual({ current: 0, best: 0 });
  });

  it('runs across month and year ends', () => {
    expect(
      streaks(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01'),
    ).toEqual({ current: 3, best: 3 });
  });
});

describe('TriviaService', () => {
  it('hides the answer until you’ve answered, using the UK date', async () => {
    const { trivia, prisma } = setup();
    const today = await trivia.today('u1', lateSummerNight);
    expect(today.date).toBe('2026-07-06');
    expect(prisma.triviaDay.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { date: '2026-07-06' } }),
    );
    expect(today.question).not.toHaveProperty('answerIndex');
    expect(today.result).toBeNull();
  });

  it('picks an unused question for a new day, once for everyone', async () => {
    const { trivia, prisma } = setup({ day: null });
    await trivia.today('u1', lateSummerNight);
    expect(prisma.triviaQuestion.count).toHaveBeenCalledWith({
      where: { active: true, days: { none: {} } },
    });
    expect(prisma.triviaDay.create).toHaveBeenCalledWith({
      data: { date: '2026-07-06', questionId: question.id },
    });
  });

  it('uses the question someone else picked at the same moment', async () => {
    const { trivia, prisma } = setup({ day: null });
    prisma.triviaQuestion.findMany.mockResolvedValue([
      { ...question, id: 'other' },
    ]);
    prisma.triviaDay.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('clash', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    const today = await trivia.today('u1');
    expect(today.question.id).toBe(question.id);
  });

  it('records an answer and reveals the right one', async () => {
    const { trivia, prisma } = setup();
    prisma.triviaAnswer.findUnique.mockResolvedValue({
      choice: 0,
      correct: false,
    });
    const result = await trivia.answer('u1', question.id, 0, lateSummerNight);
    expect(prisma.triviaAnswer.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        date: '2026-07-06',
        questionId: question.id,
        choice: 0,
        correct: false,
      },
    });
    expect(result.result).toMatchObject({
      correct: false,
      answerIndex: 1,
      reference: 'Genesis 6:14',
    });
  });

  it('gives one go per day and refuses yesterday’s question', async () => {
    const { trivia, prisma } = setup();
    prisma.triviaAnswer.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('clash', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(trivia.answer('u1', question.id, 1)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(
      trivia.answer('u1', '00000000-0000-4000-8000-000000000009', 1),
    ).rejects.toThrow('That question has closed');
  });

  it('works out the score and streak', async () => {
    const { trivia, prisma } = setup();
    prisma.triviaAnswer.findMany.mockResolvedValue([
      { date: '2026-12-01', correct: true },
      { date: '2026-12-02', correct: false },
      { date: '2026-12-03', correct: true },
    ]);
    await expect(trivia.stats('u1', '2026-12-03')).resolves.toEqual({
      correct: 2,
      answered: 3,
      streak: 3,
      bestStreak: 3,
      answeredToday: true,
    });
  });

  it('needs four different options to save a question', () => {
    const { trivia } = setup();
    expect(() =>
      trivia.createQuestion({
        question: 'Who built the ark?',
        options: ['Noah', 'noah', 'Moses', 'David'],
        answerIndex: 0,
        difficulty: 'EASY',
      }),
    ).toThrow(BadRequestException);
  });
});
