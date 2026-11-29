export enum CelebrationType {
  BIRTHDAY = 'BIRTHDAY',
  WEDDING_ANNIVERSARY = 'WEDDING_ANNIVERSARY',
}

export type CelebrationSource = {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: Date | null;
  weddingDate: Date | null;
};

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
};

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
  for (const member of members) {
    const dates: [CelebrationType, Date | null][] = [
      [CelebrationType.BIRTHDAY, member.dateOfBirth],
      [CelebrationType.WEDDING_ANNIVERSARY, member.weddingDate],
    ];
    for (const [type, date] of dates) {
      if (!date) continue;
      const month = date.getUTCMonth() + 1;
      const day = date.getUTCDate();
      const next = nextOccurrence(month, day, today);
      if (next.daysAway > days) continue;
      celebrations.push({
        memberId: member.id,
        firstName: member.firstName,
        lastName: member.lastName,
        name: `${member.firstName} ${member.lastName}`,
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
