import { describe, expect, it } from 'vitest';
import {
  CelebrationType,
  celebrationStartDate,
  nextOccurrence,
  upcomingCelebrations,
} from './celebrations';

const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe('nextOccurrence', () => {
  it('returns today with zero days away', () => {
    expect(nextOccurrence(11, 29, day('2026-11-29')).daysAway).toBe(0);
  });

  it('rolls over to next year', () => {
    const next = nextOccurrence(1, 2, day('2026-12-30'));
    expect(new Date(next.time).toISOString().slice(0, 10)).toBe('2027-01-02');
    expect(next.daysAway).toBe(3);
  });

  it('observes 29 February on 28 February in non-leap years', () => {
    const next = nextOccurrence(2, 29, day('2027-02-01'));
    expect(new Date(next.time).toISOString().slice(0, 10)).toBe('2027-02-28');
    const leap = nextOccurrence(2, 29, day('2028-02-01'));
    expect(new Date(leap.time).toISOString().slice(0, 10)).toBe('2028-02-29');
  });
});

describe('upcomingCelebrations', () => {
  const members = [
    {
      id: 'a',
      firstName: 'Ada',
      lastName: 'Bello',
      dateOfBirth: day('1990-12-01'),
      weddingDate: day('2015-11-29'),
    },
    {
      id: 'b',
      firstName: 'Tobi',
      lastName: 'Ade',
      dateOfBirth: day('1985-11-29'),
      weddingDate: null,
    },
    {
      id: 'c',
      firstName: 'Kemi',
      lastName: 'Ojo',
      dateOfBirth: day('2000-03-10'),
      weddingDate: null,
    },
    {
      id: 'd',
      firstName: 'No',
      lastName: 'Dates',
      dateOfBirth: null,
      weddingDate: null,
    },
  ];

  it('lists celebrations within the window, soonest first, without years', () => {
    const result = upcomingCelebrations(members, day('2026-11-29'), 7);
    expect(
      result.map((item) => [item.memberId, item.type, item.daysAway]),
    ).toEqual([
      ['b', CelebrationType.BIRTHDAY, 0],
      ['a', CelebrationType.WEDDING_ANNIVERSARY, 0],
      ['a', CelebrationType.BIRTHDAY, 2],
    ]);
    expect(result[0]).toEqual({
      memberId: 'b',
      firstName: 'Tobi',
      lastName: 'Ade',
      name: 'Tobi Ade',
      type: CelebrationType.BIRTHDAY,
      month: 11,
      day: 29,
      date: '2026-11-29',
      daysAway: 0,
    });
    for (const item of result)
      expect(JSON.stringify(item)).not.toMatch(/1985|1990|2015/);
  });

  it('returns only today when the window is zero days', () => {
    expect(upcomingCelebrations(members, day('2026-11-29'), 0)).toHaveLength(2);
  });
});

describe('celebrationStartDate', () => {
  const now = new Date('2026-11-29T23:30:00Z');

  it('uses the caller date when within a day of the server date', () => {
    expect(celebrationStartDate('2026-11-30', now).toISOString()).toBe(
      '2026-11-30T00:00:00.000Z',
    );
    expect(celebrationStartDate('2026-11-28', now).toISOString()).toBe(
      '2026-11-28T00:00:00.000Z',
    );
  });

  it('falls back to the server date for missing, invalid or distant dates', () => {
    for (const value of [undefined, '2026-02-30', '2026-12-05', 'nope'])
      expect(celebrationStartDate(value, now).toISOString()).toBe(
        '2026-11-29T00:00:00.000Z',
      );
  });

  describe('couples', () => {
    const couple = (lastNames: [string, string]) => [
      {
        id: 'b',
        firstName: 'Tobi',
        lastName: lastNames[1],
        dateOfBirth: null,
        weddingDate: day('2015-12-02'),
        spouseId: 'a',
      },
      {
        id: 'a',
        firstName: 'Ada',
        lastName: lastNames[0],
        dateOfBirth: null,
        weddingDate: day('2015-12-02'),
        spouseId: 'b',
      },
    ];

    it('shows a couple’s anniversary once, with both names', () => {
      const items = upcomingCelebrations(
        couple(['Bello', 'Bello']),
        day('2026-12-01'),
        7,
      );
      expect(items).toEqual([
        expect.objectContaining({
          memberId: 'a',
          name: 'Ada & Tobi Bello',
          partner: { memberId: 'b', firstName: 'Tobi', lastName: 'Bello' },
        }),
      ]);
      expect(
        upcomingCelebrations(
          couple(['Bello', 'Adeyemi']),
          day('2026-12-01'),
          7,
        )[0].name,
      ).toBe('Ada Bello & Tobi Adeyemi');
    });

    it('shows one spouse alone when the other keeps celebrations hidden', () => {
      const [, ada] = couple(['Bello', 'Bello']);
      expect(upcomingCelebrations([ada], day('2026-12-01'), 7)).toEqual([
        expect.objectContaining({
          name: 'Ada Bello',
          type: CelebrationType.WEDDING_ANNIVERSARY,
        }),
      ]);
    });
  });
});
