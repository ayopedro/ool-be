import { describe, expect, it } from 'vitest';
import { weekStart, weeklyCounts } from './dashboard-buckets';

describe('dashboard buckets', () => {
  it('finds the Monday of a week', () => {
    expect(weekStart(new Date('2026-11-29T18:00:00Z')).toISOString()).toBe(
      '2026-11-23T00:00:00.000Z',
    );
    expect(weekStart(new Date('2026-11-23T00:00:00Z')).toISOString()).toBe(
      '2026-11-23T00:00:00.000Z',
    );
  });

  it('counts dates into consecutive weeks, oldest first, ignoring older ones', () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const result = weeklyCounts(
      [
        new Date('2026-11-28T10:00:00Z'),
        new Date('2026-11-24T10:00:00Z'),
        new Date('2026-11-17T10:00:00Z'),
        new Date('2026-10-01T10:00:00Z'),
      ],
      now,
      3,
    );
    expect(result).toEqual([
      { weekStart: '2026-11-09', count: 0 },
      { weekStart: '2026-11-16', count: 1 },
      { weekStart: '2026-11-23', count: 2 },
    ]);
  });
});
