import { ACTIVE_USER } from '../auth/active-user';
import type { CalendarItem } from '../calendar/calendar.service';
import type { PrismaService } from '../database/prisma.service';
import { nextOccurrence } from '../members/celebrations';

export type ChildBirthday = {
  childId: string;
  firstName: string;
  lastName: string;
  name: string;
  month: number;
  day: number;
  /** The day it falls on, YYYY-MM-DD. */
  date: string;
  daysAway: number;
  /** Their guardians with active accounts, so members can send them wishes. */
  parents: { memberId: string; name: string }[];
  /** The viewer looks after this child. */
  mine: boolean;
};

type Prisma = Pick<PrismaService, 'child'>;

/**
 * Children's birthdays from `start` (UTC midnight) through `days` days ahead, soonest first:
 * those this member looks after (`memberId`), and those any guardian chose to share with the
 * church. Shared birthdays only count while a guardian's account is in use. Children with an
 * account in use are left out: their own profile decides. Only the day and month are given:
 * never the year or age.
 */
export async function childBirthdays(
  prisma: Prisma,
  memberId: string | null,
  start: Date,
  days: number,
  { sharedOnly = false } = {},
): Promise<ChildBirthday[]> {
  const shared = {
    birthdayShared: true,
    guardians: { some: { member: { user: ACTIVE_USER } } },
  };
  const children = await prisma.child.findMany({
    where:
      memberId && !sharedOnly
        ? { OR: [shared, { guardians: { some: { memberId } } }] }
        : shared,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      birthMonth: true,
      birthDay: true,
      member: { select: { user: { select: ACTIVE_USER_FIELDS } } },
      guardians: {
        orderBy: { createdAt: 'asc' },
        select: {
          member: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              user: { select: ACTIVE_USER_FIELDS },
            },
          },
        },
      },
    },
  });
  const birthdays: ChildBirthday[] = [];
  for (const child of children) {
    // Once they've joined, their birthday is theirs to share from their own profile.
    if (child.member && isActive(child.member.user)) continue;
    const { birthMonth: month, birthDay: day } = child;
    if (!month || !day) continue;
    const next = nextOccurrence(month, day, start);
    if (next.daysAway > days) continue;
    birthdays.push({
      childId: child.id,
      firstName: child.firstName,
      lastName: child.lastName,
      name: `${child.firstName} ${child.lastName}`,
      month,
      day,
      date: new Date(next.time).toISOString().slice(0, 10),
      daysAway: next.daysAway,
      parents: child.guardians
        .filter(({ member }) => isActive(member.user))
        .map(({ member }) => ({
          memberId: member.id,
          name: `${member.firstName} ${member.lastName}`,
        })),
      mine: child.guardians.some(({ member }) => member.id === memberId),
    });
  }
  return birthdays.sort(
    (a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name),
  );
}

const ACTIVE_USER_FIELDS = {
  isActive: true,
  isSuspended: true,
  emailVerified: true,
} as const;

function isActive(user: {
  isActive: boolean;
  isSuspended: boolean;
  emailVerified: boolean;
}) {
  return user.isActive && !user.isSuspended && user.emailVerified;
}

/**
 * Calendar entries for these birthdays. A guardian's own children link to their profile; a
 * shared one links to the first parent's page, so members can send the family wishes.
 */
export function childBirthdayItems(birthdays: ChildBirthday[]): CalendarItem[] {
  return birthdays.map((birthday) => ({
    id: `child-birthday-${birthday.childId}-${birthday.date}`,
    kind: 'birthday',
    date: birthday.date,
    title: `${birthday.name}’s birthday`,
    time: null,
    sortTime: null,
    location: null,
    path:
      birthday.mine || !birthday.parents[0]
        ? '/portal/profile'
        : `/portal/people/${birthday.parents[0].memberId}`,
    host: null,
    isCsr: false,
    repeats: false,
    replaces: null,
    private: true,
    mine: birthday.mine,
    child: { parents: birthday.parents },
  }));
}
