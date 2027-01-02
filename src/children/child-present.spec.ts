import { describe, expect, it } from 'vitest';
import type { ChildAgeBand } from '../generated/prisma/enums';
import { presentChild, type ChildRecord } from './child-present';

const child = (
  birthday: [number, number],
  ageBand: ChildAgeBand,
  ageBandSetOn = '2026-12-12',
): ChildRecord => ({
  id: 'child',
  firstName: 'Timothy',
  lastName: 'Carter',
  birthMonth: birthday[0],
  birthDay: birthday[1],
  ageBand,
  ageBandSetOn: new Date(`${ageBandSetOn}T00:00:00Z`),
  gender: 'MALE',
  birthdayShared: false,
  guardians: [
    { member: { id: 'parent', firstName: 'Mary', lastName: 'Carter' } },
  ],
});

describe('presentChild', () => {
  const now = new Date('2026-12-12T10:00:00Z');

  it('gives their birthday, age range and next birthday, never a year', () => {
    const shown = presentChild(child([12, 20], 'AGE_5_10'), now);
    expect(shown).toMatchObject({
      name: 'Timothy Carter',
      birthday: '12-20',
      ageBand: 'AGE_5_10',
      gender: 'MALE',
      canHaveAccount: false,
      grownUp: false,
      nextBirthday: { month: 12, day: 20, date: '2026-12-20', daysAway: 8 },
      guardians: [{ memberId: 'parent', name: 'Mary Carter' }],
    });
    expect(shown).not.toHaveProperty('dateOfBirth');
    expect(shown).not.toHaveProperty('age');
  });

  it('treats today as the birthday, and rolls past ones into next year', () => {
    expect(
      presentChild(child([12, 12], 'UNDER_5'), now).nextBirthday,
    ).toMatchObject({ daysAway: 0 });
    expect(presentChild(child([1, 5], 'UNDER_5'), now).nextBirthday?.date).toBe(
      '2027-01-05',
    );
  });

  it('moves the range on as the years pass, from its middle', () => {
    // 11–14 stands for 13: 14 a year on, then 15–17.
    expect(
      presentChild(child([1, 1], 'AGE_11_14', '2025-12-12'), now).ageBand,
    ).toBe('AGE_11_14');
    expect(
      presentChild(child([1, 1], 'AGE_11_14', '2024-12-12'), now).ageBand,
    ).toBe('AGE_15_17');
  });

  it('opens their own account at 15–17', () => {
    expect(presentChild(child([1, 1], 'AGE_15_17'), now).canHaveAccount).toBe(
      true,
    );
    expect(presentChild(child([1, 1], 'AGE_11_14'), now).canHaveAccount).toBe(
      false,
    );
  });

  it('shows a linked account and its own name', () => {
    const linked = (isActive: boolean) =>
      presentChild(
        {
          ...child([1, 1], 'AGE_15_17'),
          member: {
            id: 'timothy-member',
            firstName: 'Tim',
            lastName: 'Carter',
            user: { isActive },
          },
        },
        now,
      );
    expect(linked(false).account).toEqual({
      memberId: 'timothy-member',
      status: 'invited',
    });
    expect(linked(true).account?.status).toBe('joined');
    expect(linked(true).firstName).toBe('Tim');
    expect(linked(true).canHaveAccount).toBe(false);
  });

  it('flags children past 15–17 without an account', () => {
    // 15–17 stands for 16: grown up two years on.
    expect(
      presentChild(child([1, 1], 'AGE_15_17', '2024-12-12'), now).grownUp,
    ).toBe(true);
    expect(
      presentChild(child([1, 1], 'AGE_15_17', '2025-12-12'), now).grownUp,
    ).toBe(false);
  });
});
