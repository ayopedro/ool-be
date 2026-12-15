import { nextOccurrence } from '../members/celebrations';
import { ageOn, MIN_ACCOUNT_AGE } from './child-age';

/** What every child query selects. */
export const childSelect = {
  id: true,
  firstName: true,
  lastName: true,
  dateOfBirth: true,
  birthdayShared: true,
  guardians: {
    orderBy: { createdAt: 'asc' },
    select: {
      member: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} as const;

export type ChildRecord = {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: Date;
  birthdayShared: boolean;
  guardians: {
    member: { id: string; firstName: string; lastName: string };
  }[];
};

function utcToday(now: Date) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/** A child as their guardians and admins see them. */
export function presentChild(child: ChildRecord, now = new Date()) {
  const month = child.dateOfBirth.getUTCMonth() + 1;
  const day = child.dateOfBirth.getUTCDate();
  const next = nextOccurrence(month, day, utcToday(now));
  const age = ageOn(child.dateOfBirth, now);
  return {
    id: child.id,
    firstName: child.firstName,
    lastName: child.lastName,
    name: `${child.firstName} ${child.lastName}`,
    dateOfBirth: child.dateOfBirth.toISOString().slice(0, 10),
    age,
    /** Old enough for their own account: a guardian can invite them. */
    canHaveAccount: age >= MIN_ACCOUNT_AGE,
    /** Members can see their birthday (day and month only) and celebrate it. */
    birthdayShared: child.birthdayShared,
    nextBirthday: {
      month,
      day,
      date: new Date(next.time).toISOString().slice(0, 10),
      daysAway: next.daysAway,
      /** The age they turn on that day. */
      turning: age + (next.daysAway === 0 ? 0 : 1),
    },
    guardians: child.guardians.map(({ member }) => ({
      memberId: member.id,
      name: `${member.firstName} ${member.lastName}`,
    })),
  };
}

export type PresentedChild = ReturnType<typeof presentChild>;
