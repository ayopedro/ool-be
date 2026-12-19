import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { childBirthdayItems, childBirthdays } from './child-birthdays';
import { sealBirthDate } from '../personal-data/birth-date';

const active = { isActive: true, isSuspended: false, emailVerified: true };
const guardian = (id: string, user = active) => ({
  member: { id, firstName: id, lastName: 'Ade', user },
});
const child = (id: string, dateOfBirth: string, guardians: unknown[]) => ({
  id,
  firstName: id,
  lastName: 'Ade',
  ...sealBirthDate(new Date(`${dateOfBirth}T00:00:00Z`)),
  guardians,
});

function prisma(children: unknown[]) {
  const findMany = vi.fn().mockResolvedValue(children);
  return {
    findMany,
    prisma: { child: { findMany } } as unknown as PrismaService,
  };
}

const start = new Date('2026-12-15T00:00:00Z');

describe('childBirthdays', () => {
  it('finds the viewer’s children and shared ones, soonest first', async () => {
    const { prisma: db, findMany } = prisma([
      child('Kemi', '2018-12-20', [guardian('other')]),
      child('Tolu', '2019-12-16', [guardian('me')]),
      child('Ola', '2017-03-01', [guardian('other')]),
    ]);
    const birthdays = await childBirthdays(db, 'me', start, 14);
    expect(findMany.mock.calls[0][0].where.OR).toHaveLength(2);
    expect(birthdays.map((b) => [b.firstName, b.daysAway, b.mine])).toEqual([
      ['Tolu', 1, true],
      ['Kemi', 5, false],
    ]);
    expect(birthdays[1]).not.toHaveProperty('dateOfBirth');
  });

  it('only asks for shared birthdays when told to', async () => {
    const { prisma: db, findMany } = prisma([]);
    await childBirthdays(db, 'me', start, 14, { sharedOnly: true });
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      birthdayShared: true,
    });
  });

  it('leaves out children whose own account is in use', async () => {
    const { prisma: db } = prisma([
      {
        ...child('Kemi', '2010-12-20', [guardian('me')]),
        member: { user: active },
      },
      {
        ...child('Tolu', '2010-12-21', [guardian('me')]),
        member: { user: { ...active, isActive: false } },
      },
    ]);
    const birthdays = await childBirthdays(db, 'me', start, 14);
    expect(birthdays.map((b) => b.firstName)).toEqual(['Tolu']);
  });

  it('names only parents whose accounts are in use', async () => {
    const { prisma: db } = prisma([
      child('Kemi', '2018-12-20', [
        guardian('mum'),
        guardian('dad', { ...active, isSuspended: true }),
      ]),
    ]);
    const [birthday] = await childBirthdays(db, null, start, 14);
    expect(birthday.parents).toEqual([{ memberId: 'mum', name: 'mum Ade' }]);
  });
});

describe('childBirthdayItems', () => {
  it('links shared birthdays to the first parent and own ones to the profile', () => {
    const base = {
      firstName: 'Kemi',
      lastName: 'Ade',
      name: 'Kemi Ade',
      month: 12,
      day: 20,
      date: '2026-12-20',
      daysAway: 5,
      parents: [{ memberId: 'mum', name: 'Mum Ade' }],
    };
    const [shared, own] = childBirthdayItems([
      { ...base, childId: 'a', mine: false },
      { ...base, childId: 'b', mine: true },
    ]);
    expect(shared).toMatchObject({
      kind: 'birthday',
      title: 'Kemi Ade’s birthday',
      path: '/portal/people/mum',
      mine: false,
      child: { parents: base.parents },
    });
    expect(own.path).toBe('/portal/profile');
  });
});
