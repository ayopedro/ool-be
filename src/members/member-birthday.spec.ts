import { describe, expect, it } from 'vitest';
import {
  currentAgeBand,
  formatBirthday,
  parseBirthday,
  withoutYear,
} from './member-birthday';

const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe('member birthdays and age ranges', () => {
  it('reads and writes a birthday as MM-DD', () => {
    expect(parseBirthday('02-29')).toEqual({ birthMonth: 2, birthDay: 29 });
    expect(parseBirthday(null)).toEqual({ birthMonth: null, birthDay: null });
    expect(() => parseBirthday('04-31')).toThrow();
    expect(formatBirthday({ birthMonth: 3, birthDay: 4 })).toBe('03-04');
    expect(formatBirthday({ birthMonth: null, birthDay: null })).toBeNull();
  });

  it('moves an age range on as the years pass', () => {
    const chosen = day('2027-01-03');
    expect(currentAgeBand('AGE_25_34', chosen, day('2027-06-01'))).toBe(
      'AGE_25_34',
    );
    expect(currentAgeBand('AGE_25_34', chosen, day('2032-01-03'))).toBe(
      'AGE_35_44',
    );
    expect(currentAgeBand('UNDER_18', chosen, day('2029-01-03'))).toBe(
      'AGE_18_24',
    );
    expect(currentAgeBand('AGE_55_PLUS', chosen, day('2060-01-01'))).toBe(
      'AGE_55_PLUS',
    );
    // A range with no starting day stays as it is.
    expect(currentAgeBand('AGE_45_54', null, day('2060-01-01'))).toBe(
      'AGE_45_54',
    );
  });

  it('keeps no year from a full date of birth', () => {
    const kept = withoutYear(day('1990-01-02'), day('2027-01-03'));
    expect(kept).toEqual({
      birthMonth: 1,
      birthDay: 2,
      ageBand: 'AGE_35_44',
      ageBandSetOn: day('2027-01-03'),
    });
    expect(JSON.stringify(kept)).not.toContain('1990');
  });
});
