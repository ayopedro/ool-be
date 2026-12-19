import { nextOccurrence } from '../members/celebrations';
import { openBirthDate } from '../personal-data/birth-date';
import { ageOn, CHILD_MAX_AGE, MIN_ACCOUNT_AGE } from './child-age';

/** What every child query selects. */
export const childSelect = {
  id: true,
  firstName: true,
  lastName: true,
  encryptedDateOfBirth: true,
  birthdayShared: true,
  member: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      encryptedDateOfBirth: true,
      user: { select: { isActive: true } },
    },
  },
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
  encryptedDateOfBirth: string | null;
  birthdayShared: boolean;
  member?: {
    id: string;
    firstName: string;
    lastName: string;
    encryptedDateOfBirth: string | null;
    user: { isActive: boolean };
  } | null;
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
export function presentChild(record: ChildRecord, now = new Date()) {
  const account = record.member ?? null;
  // Once they have their own account, its name and birthday win.
  const dateOfBirth =
    openBirthDate(account?.encryptedDateOfBirth ?? null) ??
    openBirthDate(record.encryptedDateOfBirth);
  if (!dateOfBirth) throw new Error(`Child ${record.id} has no date of birth`);
  const child = account
    ? {
        ...record,
        firstName: account.firstName,
        lastName: account.lastName,
        dateOfBirth,
      }
    : { ...record, dateOfBirth };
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
    /** Old enough for their own account and not invited yet: a guardian can invite them. */
    canHaveAccount: !account && age >= MIN_ACCOUNT_AGE,
    /** Their own account: `invited` until they finish signing up, then `joined`. */
    account: account
      ? {
          memberId: account.id,
          status: account.user.isActive
            ? ('joined' as const)
            : ('invited' as const),
        }
      : null,
    /** 18 or over with no account of their own: guardians should invite them or remove them. */
    grownUp: !account && age >= CHILD_MAX_AGE,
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
