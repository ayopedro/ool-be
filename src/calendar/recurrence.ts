import type { EventRepeat, Prisma } from '../generated/prisma/client';

export type RepeatRule = {
  date: string;
  repeat: EventRepeat | null;
  repeatUntil: string | null;
  skipDates: string[];
  /** Last day of a one-off event that spans several days. */
  endDate?: string | null;
};

const DAY_MS = 86_400_000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export function dayToTime(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date);
}

export function timeToDay(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

export function addDays(day: string, days: number) {
  return timeToDay(dayToTime(day) + days * DAY_MS);
}

export function daysBetween(from: string, to: string) {
  return Math.round((dayToTime(to) - dayToTime(from)) / DAY_MS);
}

function weekday(day: string) {
  return new Date(dayToTime(day)).getUTCDay();
}

/** Which weekday of the month a date falls on: 1 to 4, or -1 for the fifth (treated as "last"). */
function weekOfMonth(day: string) {
  const n = Math.ceil(Number(day.slice(8, 10)) / 7);
  return n >= 5 ? -1 : n;
}

/** The nth (or last, for -1) given weekday of a month, as YYYY-MM-DD. */
function nthWeekday(year: number, month: number, day: number, n: number) {
  if (n === -1) {
    const last = new Date(Date.UTC(year, month + 1, 0));
    const back = (last.getUTCDay() - day + 7) % 7;
    return timeToDay(last.getTime() - back * DAY_MS);
  }
  const first = new Date(Date.UTC(year, month, 1));
  const ahead = (day - first.getUTCDay() + 7) % 7;
  return timeToDay(first.getTime() + (ahead + (n - 1) * 7) * DAY_MS);
}

/**
 * The rule with dates taken over by special events added to its skipped dates,
 * e.g. a thanksgiving service replacing the usual Sunday service.
 */
export function withReplacements<T extends RepeatRule>(
  rule: T & { replacements?: { date: string }[] },
): RepeatRule {
  return {
    date: rule.date,
    repeat: rule.repeat,
    repeatUntil: rule.repeatUntil,
    endDate: rule.endDate ?? null,
    skipDates: [
      ...rule.skipDates,
      ...(rule.replacements ?? []).map((item) => item.date),
    ],
  };
}

/** Every date an event happens on between `from` and `to` (inclusive), skipping cancelled dates. */
export function occurrences(rule: RepeatRule, from: string, to: string) {
  const end =
    rule.repeat && rule.repeatUntil && rule.repeatUntil < to
      ? rule.repeatUntil
      : to;
  const dates: string[] = [];
  if (!rule.repeat) {
    // A one-off event is on every day from its date to its last day.
    const last =
      rule.endDate && rule.endDate > rule.date ? rule.endDate : rule.date;
    for (
      let date = rule.date > from ? rule.date : from;
      date <= last && date <= to;
      date = addDays(date, 1)
    )
      dates.push(date);
  } else if (rule.repeat === 'MONTHLY') {
    const day = weekday(rule.date);
    const n = weekOfMonth(rule.date);
    const start = rule.date > from ? rule.date : from;
    let year = Number(start.slice(0, 4));
    let month = Number(start.slice(5, 7)) - 1;
    while (`${year}-${String(month + 1).padStart(2, '0')}` <= end.slice(0, 7)) {
      const date = nthWeekday(year, month, day, n);
      if (date >= rule.date && date >= from && date <= end) dates.push(date);
      month += 1;
      if (month === 12) {
        month = 0;
        year += 1;
      }
    }
  } else {
    const step = rule.repeat === 'FORTNIGHTLY' ? 14 : 7;
    const gap = Math.max(0, daysBetween(rule.date, from));
    let date = addDays(rule.date, Math.ceil(gap / step) * step);
    while (date <= end) {
      dates.push(date);
      date = addDays(date, step);
    }
  }
  const skipped = new Set(rule.skipDates);
  return dates.filter((date) => !skipped.has(date));
}

/**
 * The next date an event happens on, from `today`, or null when it has finished. A multi-day
 * event still running gives today.
 */
export function nextOccurrence(rule: RepeatRule, today: string) {
  return occurrences(rule, today, addDays(today, 400))[0] ?? null;
}

/** An iCalendar RRULE for a repeating event, or null. `timed` events need UNTIL in UTC. */
export function rrule(rule: RepeatRule, timed: boolean) {
  if (!rule.repeat) return null;
  const parts =
    rule.repeat === 'MONTHLY'
      ? [
          'FREQ=MONTHLY',
          `BYDAY=${weekOfMonth(rule.date)}${WEEKDAYS[weekday(rule.date)]}`,
        ]
      : rule.repeat === 'FORTNIGHTLY'
        ? ['FREQ=WEEKLY', 'INTERVAL=2']
        : ['FREQ=WEEKLY'];
  if (rule.repeatUntil) {
    const compact = rule.repeatUntil.replaceAll('-', '');
    parts.push(`UNTIL=${timed ? `${compact}T235959Z` : compact}`);
  }
  return parts.join(';');
}

/** Local wall time (HH:mm) of an instant in a timezone. */
export function localTime(instant: Date, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const get = (type: string) =>
      parts.find((part) => part.type === type)?.value ?? '00';
    return `${get('hour')}:${get('minute')}`;
  } catch {
    return null;
  }
}

/** Events still on from `day`: one-off events that start or end then or later, and repeating ones not yet finished. */
export function stillOn(day: string): Prisma.EventWhereInput[] {
  return [
    {
      repeat: null,
      OR: [{ date: { gte: day } }, { endDate: { gte: day } }],
    },
    {
      repeat: { not: null },
      OR: [{ repeatUntil: null }, { repeatUntil: { gte: day } }],
    },
  ];
}
