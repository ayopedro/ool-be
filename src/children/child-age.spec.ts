import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  ageOn,
  assertOldEnoughForAccount,
  parseChildDateOfBirth,
} from './child-age';

const now = new Date('2026-12-12T10:00:00Z');
const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe('ageOn', () => {
  it('counts a birthday only once it has come', () => {
    expect(ageOn(day('2011-12-12'), now)).toBe(15);
    expect(ageOn(day('2011-12-13'), now)).toBe(14);
    expect(ageOn(day('2011-11-30'), now)).toBe(15);
  });
});

describe('parseChildDateOfBirth', () => {
  it('accepts children under 18', () => {
    expect(parseChildDateOfBirth('2020-05-01', now)).toEqual(day('2020-05-01'));
    expect(parseChildDateOfBirth('2008-12-13', now)).toEqual(day('2008-12-13'));
  });

  it('rejects anyone 18 or over, future dates and nonsense', () => {
    for (const value of [
      '2008-12-12',
      '1990-01-01',
      '2030-01-01',
      '2020-02-30',
    ])
      expect(() => parseChildDateOfBirth(value, now)).toThrow(
        BadRequestException,
      );
  });
});

describe('assertOldEnoughForAccount', () => {
  it('lets people 15 and over, or with no date, through', () => {
    expect(() => assertOldEnoughForAccount(null, now)).not.toThrow();
    expect(() =>
      assertOldEnoughForAccount(day('2011-12-12'), now),
    ).not.toThrow();
  });

  it('turns away anyone under 15', () => {
    expect(() => assertOldEnoughForAccount(day('2011-12-13'), now)).toThrow(
      /15 or older/,
    );
  });
});
