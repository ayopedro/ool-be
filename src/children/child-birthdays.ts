import type { PrismaService } from '../database/prisma.service';
import { nextOccurrence } from '../members/celebrations';

export type ChildBirthday = {
  childId: string;
  name: string;
  /** The day it falls on, YYYY-MM-DD. */
  date: string;
  daysAway: number;
};

/**
 * Birthdays of the children this member looks after, from `start` (UTC midnight) through `days`
 * days ahead. Only for the member's own view: children's birthdays are never shared.
 */
export async function guardedChildBirthdays(
  prisma: Pick<PrismaService, 'child'>,
  memberId: string,
  start: Date,
  days: number,
): Promise<ChildBirthday[]> {
  const children = await prisma.child.findMany({
    where: { guardians: { some: { memberId } } },
    select: { id: true, firstName: true, lastName: true, dateOfBirth: true },
  });
  const birthdays: ChildBirthday[] = [];
  for (const child of children) {
    const next = nextOccurrence(
      child.dateOfBirth.getUTCMonth() + 1,
      child.dateOfBirth.getUTCDate(),
      start,
    );
    if (next.daysAway > days) continue;
    birthdays.push({
      childId: child.id,
      name: `${child.firstName} ${child.lastName}`,
      date: new Date(next.time).toISOString().slice(0, 10),
      daysAway: next.daysAway,
    });
  }
  return birthdays.sort((a, b) => a.daysAway - b.daysAway);
}
