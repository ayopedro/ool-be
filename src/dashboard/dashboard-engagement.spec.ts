import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { MemberService } from '../members/member.service';
import { DashboardService } from './dashboard.service';

// 12:00 UTC on Tuesday 1 December 2026.
const now = new Date('2026-12-01T12:00:00Z');

function service() {
  const prisma = {
    userActiveDay: {
      findMany: vi.fn().mockResolvedValue([
        { userId: 'a', date: '2026-12-01' },
        { userId: 'b', date: '2026-12-01' },
        { userId: 'a', date: '2026-11-30' },
        { userId: 'c', date: '2026-11-20' },
      ]),
      groupBy: vi.fn().mockResolvedValue([
        { userId: 'a', _min: { date: '2026-12-01' } },
        { userId: 'b', _min: { date: '2026-11-03' } },
        { userId: 'c', _min: { date: '2025-01-01' } },
      ]),
    },
    auditEvent: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { createdAt: new Date('2026-12-01T09:00:00Z') },
          { createdAt: new Date('2026-11-30T23:30:00Z') },
        ]),
    },
    user: { count: vi.fn().mockResolvedValue(10) },
    triviaAnswer: {
      count: vi.fn().mockResolvedValueOnce(5).mockResolvedValueOnce(3),
      findMany: vi.fn().mockResolvedValue([{ userId: 'a' }, { userId: 'b' }]),
    },
  };
  return new DashboardService(
    prisma as unknown as PrismaService,
    {} as MemberService,
  ) as unknown as {
    engagement: (now: Date) => Promise<
      Record<string, unknown> & {
        daily: { date: string; active: number; signIns: number }[];
      }
    >;
    trivia: (now: Date) => Promise<unknown>;
  };
}

describe('dashboard engagement', () => {
  it('counts distinct active members by UK day, week and month', async () => {
    const result = await service().engagement(now);
    expect(result).toMatchObject({
      members: 10,
      activeToday: 2,
      activeWeek: 2,
      activeMonth: 3,
      joinedThisMonth: 1,
      joinedLastMonth: 1,
    });
    expect(result.daily).toHaveLength(30);
    // 23:30 UTC on 30 November is still 30 November in the UK (GMT).
    expect(result.daily.at(-2)).toMatchObject({
      date: '2026-11-30',
      signIns: 1,
    });
    // 23:30 UTC on 30 November is still 30 November in the UK (GMT).
    expect(result.daily.at(-2)).toMatchObject({
      date: '2026-11-30',
      signIns: 1,
    });
    expect(result.daily.at(-1)).toEqual({
      date: '2026-12-01',
      active: 2,
      signIns: 1,
    });
  });

  it('sums today’s trivia', async () => {
    await expect(service().trivia(now)).resolves.toEqual({
      answeredToday: 5,
      correctToday: 3,
      playersThisWeek: 2,
    });
  });
});
