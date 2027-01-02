import type { ChildAgeBand, MemberGender } from '../generated/prisma/enums';
import { nextOccurrence } from '../members/celebrations';
import { formatBirthday, utcDay } from '../members/member-birthday';
import { currentChildBand } from './child-age';

/** What every child query selects. */
export const childSelect = {
  id: true,
  firstName: true,
  lastName: true,
  birthMonth: true,
  birthDay: true,
  ageBand: true,
  ageBandSetOn: true,
  gender: true,
  birthdayShared: true,
  member: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      user: { select: { isActive: true } },
    },
  },
  guardians: {
    orderBy: { createdAt: 'asc' },
    select: {
      member: { select: { id: true, firstName: true, lastName: true } },
    },
  },
  linkRequest: {
    select: { member: { select: { firstName: true, lastName: true } } },
  },
} as const;

export type ChildRecord = {
  id: string;
  firstName: string;
  lastName: string;
  birthMonth: number | null;
  birthDay: number | null;
  ageBand: ChildAgeBand | null;
  ageBandSetOn: Date | null;
  gender: MemberGender;
  birthdayShared: boolean;
  member?: {
    id: string;
    firstName: string;
    lastName: string;
    user: { isActive: boolean };
  } | null;
  guardians: {
    member: { id: string; firstName: string; lastName: string };
  }[];
  linkRequest?: { member: { firstName: string; lastName: string } } | null;
};

/** A child as their guardians and admins see them: their birthday and age range, never a year. */
export function presentChild(record: ChildRecord, now = new Date()) {
  const account = record.member ?? null;
  // Once they have their own account, its name wins.
  const firstName = account?.firstName ?? record.firstName;
  const lastName = account?.lastName ?? record.lastName;
  const ageBand = currentChildBand(record.ageBand, record.ageBandSetOn, now);
  const next =
    record.birthMonth && record.birthDay
      ? nextOccurrence(record.birthMonth, record.birthDay, utcDay(now))
      : null;
  return {
    id: record.id,
    firstName,
    lastName,
    name: `${firstName} ${lastName}`,
    /** "MM-DD". */
    birthday: formatBirthday(record),
    /** Their age range now; null once they're past 15–17. */
    ageBand,
    /** MALE (boy), FEMALE (girl), or UNSPECIFIED for children added before it was asked. */
    gender: record.gender,
    /** Old enough for their own account (15–17) and not invited yet: a guardian can invite them. */
    canHaveAccount: !account && ageBand === 'AGE_15_17',
    /** Their own account: `invited` until they finish signing up, then `joined`. */
    account: account
      ? {
          memberId: account.id,
          status: account.user.isActive
            ? ('joined' as const)
            : ('invited' as const),
        }
      : null,
    /** Asked a member who signed up themselves to confirm they're this child: waiting on them. */
    linkRequested: record.linkRequest
      ? {
          name: `${record.linkRequest.member.firstName} ${record.linkRequest.member.lastName}`,
        }
      : null,
    /** Past 15–17 with no account of their own: guardians should invite them or remove them. */
    grownUp: !account && Boolean(record.ageBand) && !ageBand,
    /** Members can see their birthday (day and month only) and celebrate it. */
    birthdayShared: record.birthdayShared,
    nextBirthday:
      next && record.birthMonth && record.birthDay
        ? {
            month: record.birthMonth,
            day: record.birthDay,
            date: new Date(next.time).toISOString().slice(0, 10),
            daysAway: next.daysAway,
          }
        : null,
    guardians: record.guardians.map(({ member }) => ({
      memberId: member.id,
      name: `${member.firstName} ${member.lastName}`,
    })),
  };
}

export type PresentedChild = ReturnType<typeof presentChild>;
