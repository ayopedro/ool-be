import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { TRIVIA_DAYS, triviaOverview } from './dashboard-trivia';

// 12:00 UTC on Tuesday 1 December 2026.
const now = new Date('2026-12-01T12:00:00Z');

function prisma(question: unknown = null) {
  return {
    triviaDay: { findUnique: vi.fn().mockResolvedValue(question) },
    triviaAnswer: {
      groupBy: vi.fn().mockResolvedValue([
        { date: '2026-12-01', correct: true, _count: { _all: 3 } },
        { date: '2026-12-01', correct: false, _count: { _all: 2 } },
        { date: '2026-11-30', correct: true, _count: { _all: 1 } },
      ]),
      findMany: vi.fn().mockResolvedValue([
        { userId: 'a', date: '2026-12-01' },
        { userId: 'b', date: '2026-11-30' },
        { userId: 'a', date: '2026-11-29' },
        { userId: 'c', date: '2026-11-22' },
        { userId: 'a', date: '2026-11-20' },
      ]),
    },
    triviaQuestion: {
      count: vi.fn().mockResolvedValueOnce(12).mockResolvedValueOnce(40),
    },
  } as unknown as PrismaService;
}

describe('trivia overview', () => {
  it('sums today, this week against last, and the fortnight by day', async () => {
    const result = await triviaOverview(
      prisma({ question: { question: 'Who built the ark?', reference: null } }),
      now,
    );
    expect(result).toMatchObject({
      question: { text: 'Who built the ark?', reference: null },
      answeredToday: 5,
      correctToday: 3,
      playersThisWeek: 2,
      playersLastWeek: 2,
      questionsLeft: 12,
      activeQuestions: 40,
    });
    expect(result.daily).toHaveLength(TRIVIA_DAYS);
    expect(result.daily[0].date).toBe('2026-11-18');
    expect(result.daily.at(-2)).toEqual({
      date: '2026-11-30',
      answered: 1,
      correct: 1,
    });
  });

  it('has no question until someone opens today’s trivia', async () => {
    const result = await triviaOverview(prisma(), now);
    expect(result.question).toBeNull();
  });
});
