import { describe, expect, it } from 'vitest';
import { ageBandFor, parseDateOfBirth } from './member-age';

describe('member age bands', () => {
  it.each([
    ['2008-07-01', '2026-06-30', 'UNDER_18'],
    ['2008-07-01', '2026-07-01', 'AGE_18_24'],
    ['2001-07-01', '2026-06-30', 'AGE_18_24'],
    ['2001-07-01', '2026-07-01', 'AGE_25_34'],
    ['1991-07-01', '2026-06-30', 'AGE_25_34'],
    ['1991-07-01', '2026-07-01', 'AGE_35_44'],
    ['1981-07-01', '2026-06-30', 'AGE_35_44'],
    ['1981-07-01', '2026-07-01', 'AGE_45_54'],
    ['1971-07-01', '2026-06-30', 'AGE_45_54'],
    ['1971-07-01', '2026-07-01', 'AGE_55_PLUS'],
    ['2004-02-29', '2022-02-28', 'UNDER_18'],
    ['2004-02-29', '2022-03-01', 'AGE_18_24'],
  ])('calculates %s on %s', (dob, now, expected) => {
    expect(
      ageBandFor(new Date(`${dob}T00:00:00Z`), new Date(`${now}T00:00:00Z`)),
    ).toBe(expected);
  });

  it('rejects invalid and future dates', () => {
    expect(() => parseDateOfBirth('2023-02-29')).toThrow();
    expect(() => parseDateOfBirth('9999-12-31')).toThrow();
    expect(parseDateOfBirth(null)).toBeNull();
    expect(ageBandFor(null, new Date())).toBeNull();
  });
});
