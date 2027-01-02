import { memberName } from './member-name';

export enum CelebrationType {
  BIRTHDAY = 'BIRTHDAY',
  WEDDING_ANNIVERSARY = 'WEDDING_ANNIVERSARY',
}

export type CelebrationSource = {
  id: string;
  firstName: string;
  lastName: string;
  /** Members may be addressed by a title; children aren't. */
  title?: string | null;
  addressByTitle?: boolean;
  dateOfBirth: Date | null;
  weddingDate: Date | null;
  /** Their confirmed spouse, whose anniversary is the same one. */
  spouseId?: string | null;
};

type Partner = { memberId: string; firstName: string; lastName: string };

export type Celebration = {
  memberId: string;
  firstName: string;
  lastName: string;
  name: string;
  type: CelebrationType;
  month: number;
  day: number;
  date: string;
  daysAway: number;
  /** For a couple's anniversary, the other spouse. It's shown once, with both names. */
  partner?: Partner;
};

type Named = {
  firstName: string;
  lastName: string;
  title?: string | null;
  addressByTitle?: boolean;
};

const nameOf = (person: Named) =>
  memberName({
    ...person,
    title: person.title ?? null,
    addressByTitle: person.addressByTitle ?? false,
  });

/**
 * "Mary & Joseph Carter", or "Mary Carter & Joseph Hughes" when their surnames differ. When either is
 * addressed by a title, both full names: "Pastor Mary Carter & Joseph Carter".
 */
export function coupleName(a: Named, b: Named) {
  if ((a.addressByTitle && a.title) || (b.addressByTitle && b.title))
    return `${nameOf(a)} & ${nameOf(b)}`;
  return a.lastName === b.lastName
    ? `${a.firstName} & ${b.firstName} ${a.lastName}`
    : `${a.firstName} ${a.lastName} & ${b.firstName} ${b.lastName}`;
}

const sameDay = (a: Date, b: Date) =>
  a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate();

const DAY_MS = 86_400_000;

function utcDay(year: number, month: number, day: number) {
  return Date.UTC(year, month - 1, day);
}

function isLeapYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Next occurrence of month/day on or after `today` (UTC midnight). 29 Feb falls on 28 Feb in non-leap years. */
export function nextOccurrence(month: number, day: number, today: Date) {
  const start = utcDay(
    today.getUTCFullYear(),
    today.getUTCMonth() + 1,
    today.getUTCDate(),
  );
  for (const year of [today.getUTCFullYear(), today.getUTCFullYear() + 1]) {
    const observedDay =
      month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
    const time = utcDay(year, month, observedDay);
    if (time >= start)
      return { time, daysAway: Math.round((time - start) / DAY_MS) };
  }
  throw new Error('unreachable');
}

/**
 * Celebrations from `today` through `days` days ahead, soonest first.
 * Only the month and day are exposed: never the year, age or years married.
 */
export function upcomingCelebrations(
  members: CelebrationSource[],
  today: Date,
  days: number,
): Celebration[] {
  const celebrations: Celebration[] = [];
  const byId = new Map(members.map((member) => [member.id, member]));
  for (const member of members) {
    // A couple both showing their celebrations share one anniversary, listed under one of them.
    const spouse = member.spouseId ? byId.get(member.spouseId) : undefined;
    const couple =
      spouse?.weddingDate &&
      member.weddingDate &&
      sameDay(spouse.weddingDate, member.weddingDate)
        ? spouse
        : undefined;
    const dates: [CelebrationType, Date | null][] = [
      [CelebrationType.BIRTHDAY, member.dateOfBirth],
      [CelebrationType.WEDDING_ANNIVERSARY, member.weddingDate],
    ];
    for (const [type, date] of dates) {
      if (!date) continue;
      const shared = type === CelebrationType.WEDDING_ANNIVERSARY && couple;
      if (shared && couple.id < member.id) continue;
      const month = date.getUTCMonth() + 1;
      const day = date.getUTCDate();
      const next = nextOccurrence(month, day, today);
      if (next.daysAway > days) continue;
      celebrations.push({
        memberId: member.id,
        firstName: member.firstName,
        lastName: member.lastName,
        name: shared ? coupleName(member, couple) : nameOf(member),
        ...(shared
          ? {
              partner: {
                memberId: couple.id,
                firstName: couple.firstName,
                lastName: couple.lastName,
              },
            }
          : {}),
        type,
        month,
        day,
        date: new Date(next.time).toISOString().slice(0, 10),
        daysAway: next.daysAway,
      });
    }
  }
  return celebrations.sort(
    (a, b) =>
      a.daysAway - b.daysAway ||
      a.type.localeCompare(b.type) ||
      a.lastName.localeCompare(b.lastName) ||
      a.firstName.localeCompare(b.firstName),
  );
}

/** Accept the caller's local calendar date only when it is within a day of the server's UTC date. */
export function celebrationStartDate(from: string | undefined, now: Date) {
  const serverToday = new Date(
    utcDay(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate()),
  );
  if (!from) return serverToday;
  const requested = new Date(`${from}T00:00:00.000Z`);
  if (
    Number.isNaN(requested.getTime()) ||
    requested.toISOString().slice(0, 10) !== from ||
    Math.abs(requested.getTime() - serverToday.getTime()) > DAY_MS
  )
    return serverToday;
  return requested;
}
