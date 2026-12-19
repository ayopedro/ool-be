import { describe, expect, it } from 'vitest';
import { presentChild, type ChildRecord } from './child-present';
import { sealBirthDate } from '../personal-data/birth-date';

const child = (dateOfBirth: string): ChildRecord => ({
  id: 'child',
  firstName: 'Tolu',
  lastName: 'Ade',
  ...sealBirthDate(new Date(`${dateOfBirth}T00:00:00Z`)),
  guardians: [{ member: { id: 'parent', firstName: 'Ayo', lastName: 'Ade' } }],
});

describe('presentChild', () => {
  const now = new Date('2026-12-12T10:00:00Z');

  it('gives the next birthday and the age they turn', () => {
    expect(presentChild(child('2019-12-20'), now)).toMatchObject({
      name: 'Tolu Ade',
      dateOfBirth: '2019-12-20',
      age: 6,
      canHaveAccount: false,
      nextBirthday: {
        month: 12,
        day: 20,
        date: '2026-12-20',
        daysAway: 8,
        turning: 7,
      },
      guardians: [{ memberId: 'parent', name: 'Ayo Ade' }],
    });
  });

  it('treats today as the birthday, and rolls past ones into next year', () => {
    expect(presentChild(child('2016-12-12'), now).nextBirthday).toMatchObject({
      daysAway: 0,
      turning: 10,
    });
    expect(presentChild(child('2016-01-05'), now).nextBirthday.date).toBe(
      '2027-01-05',
    );
  });

  it('says when they are old enough for their own account', () => {
    expect(presentChild(child('2011-12-12'), now).canHaveAccount).toBe(true);
    expect(presentChild(child('2011-12-13'), now).canHaveAccount).toBe(false);
  });

  it('shows a linked account and its own name and birthday', () => {
    const linked = (isActive: boolean) =>
      presentChild(
        {
          ...child('2010-01-01'),
          member: {
            id: 'tolu-member',
            firstName: 'Tolulope',
            lastName: 'Ade',
            ...sealBirthDate(new Date('2010-02-02T00:00:00Z')),
            user: { isActive },
          },
        },
        now,
      );
    expect(linked(false).account).toEqual({
      memberId: 'tolu-member',
      status: 'invited',
    });
    expect(linked(true).account?.status).toBe('joined');
    expect(linked(true).firstName).toBe('Tolulope');
    expect(linked(true).dateOfBirth).toBe('2010-02-02');
    expect(linked(true).canHaveAccount).toBe(false);
  });

  it('flags children who turned 18 without an account', () => {
    expect(presentChild(child('2008-12-12'), now).grownUp).toBe(true);
    expect(presentChild(child('2008-12-13'), now).grownUp).toBe(false);
  });
});
