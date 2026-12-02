import { describe, expect, it } from 'vitest';
import { nextOccurrence, occurrences, rrule } from './recurrence';

const rule = (
  date: string,
  repeat: 'WEEKLY' | 'FORTNIGHTLY' | 'MONTHLY' | null,
  extra: { repeatUntil?: string; skipDates?: string[]; endDate?: string } = {},
) => ({
  date,
  repeat,
  repeatUntil: extra.repeatUntil ?? null,
  skipDates: extra.skipDates ?? [],
  endDate: extra.endDate ?? null,
});

describe('occurrences', () => {
  it('puts an event over several days on each of its days, and keeps it next while it runs', () => {
    const convention = rule('2026-12-14', null, { endDate: '2026-12-16' });
    expect(occurrences(convention, '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
    ]);
    expect(occurrences(convention, '2026-12-15', '2026-12-15')).toEqual([
      '2026-12-15',
    ]);
    expect(nextOccurrence(convention, '2026-12-15')).toBe('2026-12-15');
    expect(nextOccurrence(convention, '2026-12-17')).toBeNull();
  });

  it('returns a one-off event only inside the range', () => {
    expect(
      occurrences(rule('2026-12-06', null), '2026-12-01', '2026-12-31'),
    ).toEqual(['2026-12-06']);
    expect(
      occurrences(rule('2026-11-06', null), '2026-12-01', '2026-12-31'),
    ).toEqual([]);
  });

  it('repeats weekly from the first date, skipping cancelled dates and stopping at the end date', () => {
    const sunday = rule('2026-11-01', 'WEEKLY', {
      skipDates: ['2026-12-13'],
      repeatUntil: '2026-12-20',
    });
    expect(occurrences(sunday, '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-06',
      '2026-12-20',
    ]);
  });

  it('repeats fortnightly on the same rhythm', () => {
    expect(
      occurrences(
        rule('2026-11-04', 'FORTNIGHTLY'),
        '2026-12-01',
        '2026-12-31',
      ),
    ).toEqual(['2026-12-02', '2026-12-16', '2026-12-30']);
  });

  it('repeats monthly on the same weekday of the month', () => {
    // 6 December 2026 is the first Sunday of the month.
    expect(
      occurrences(rule('2026-12-06', 'MONTHLY'), '2026-12-01', '2027-03-31'),
    ).toEqual(['2026-12-06', '2027-01-03', '2027-02-07', '2027-03-07']);
    // 29 November 2026 is the fifth Sunday, so it repeats on the last Sunday.
    expect(
      occurrences(rule('2026-11-29', 'MONTHLY'), '2026-12-01', '2027-02-28'),
    ).toEqual(['2026-12-27', '2027-01-31', '2027-02-28']);
  });

  it('never starts before the first date', () => {
    expect(
      occurrences(rule('2026-12-20', 'WEEKLY'), '2026-12-01', '2026-12-31'),
    ).toEqual(['2026-12-20', '2026-12-27']);
    expect(nextOccurrence(rule('2026-11-01', 'WEEKLY'), '2026-12-02')).toBe(
      '2026-12-06',
    );
    expect(
      nextOccurrence(
        rule('2026-11-01', 'WEEKLY', { repeatUntil: '2026-11-30' }),
        '2026-12-02',
      ),
    ).toBeNull();
  });
});

describe('rrule', () => {
  it('describes each repeat for calendar apps', () => {
    expect(rrule(rule('2026-12-06', null), true)).toBeNull();
    expect(rrule(rule('2026-12-06', 'WEEKLY'), true)).toBe('FREQ=WEEKLY');
    expect(
      rrule(
        rule('2026-12-06', 'FORTNIGHTLY', { repeatUntil: '2027-06-30' }),
        true,
      ),
    ).toBe('FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630T235959Z');
    expect(rrule(rule('2026-12-06', 'MONTHLY'), false)).toBe(
      'FREQ=MONTHLY;BYDAY=1SU',
    );
    expect(
      rrule(
        rule('2026-11-29', 'MONTHLY', { repeatUntil: '2027-06-30' }),
        false,
      ),
    ).toBe('FREQ=MONTHLY;BYDAY=-1SU;UNTIL=20270630');
  });
});
