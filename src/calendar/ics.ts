/** A minimal iCalendar (RFC 5545) writer for calendar subscriptions. */

export type IcsEvent = {
  uid: string;
  title: string;
  /** First (or only) date, YYYY-MM-DD. */
  date: string;
  /** Local start time HH:mm, or null for an all-day entry. */
  time: string | null;
  timezone: string;
  durationMinutes: number;
  /** Last day of an all-day event that spans several days. */
  endDate?: string | null;
  description?: string | null;
  location?: string | null;
  url?: string | null;
  rrule?: string | null;
  exdates?: string[];
};

export function escapeText(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Folds a content line to 75 octets, as the format requires, without splitting a character. */
export function fold(line: string) {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = lines.length ? 74 : 75;
    if (size + bytes > limit) {
      lines.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += bytes;
  }
  lines.push(current);
  return lines.join('\r\n ');
}

const compactDate = (day: string) => day.replaceAll('-', '');

function nextDay(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + 1))
    .toISOString()
    .slice(0, 10);
}

function stamp(now: Date) {
  return now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

function eventLines(event: IcsEvent, now: Date) {
  const lines = ['BEGIN:VEVENT', `UID:${event.uid}`, `DTSTAMP:${stamp(now)}`];
  if (event.time) {
    const start = `${compactDate(event.date)}T${event.time.replace(':', '')}00`;
    lines.push(`DTSTART;TZID=${event.timezone}:${start}`);
    lines.push(`DURATION:PT${Math.max(1, event.durationMinutes)}M`);
    if (event.exdates?.length)
      lines.push(
        `EXDATE;TZID=${event.timezone}:${event.exdates
          .map((day) => `${compactDate(day)}T${event.time!.replace(':', '')}00`)
          .join(',')}`,
      );
  } else {
    lines.push(`DTSTART;VALUE=DATE:${compactDate(event.date)}`);
    if (event.endDate && event.endDate > event.date)
      // The end of an all-day event is the day after its last day.
      lines.push(`DTEND;VALUE=DATE:${compactDate(nextDay(event.endDate))}`);
    else lines.push('DURATION:P1D');
    if (event.exdates?.length)
      lines.push(
        `EXDATE;VALUE=DATE:${event.exdates.map(compactDate).join(',')}`,
      );
  }
  if (event.rrule) lines.push(`RRULE:${event.rrule}`);
  lines.push(`SUMMARY:${escapeText(event.title)}`);
  if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
  const description = [event.description, event.url]
    .filter(Boolean)
    .join('\n\n');
  if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
  if (event.url) lines.push(`URL:${event.url}`);
  lines.push('END:VEVENT');
  return lines;
}

export function buildCalendar(name: string, events: IcsEvent[], now: Date) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Oasis of Life//Church calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    'X-WR-TIMEZONE:Europe/London',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
    ...events.flatMap((event) => eventLines(event, now)),
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
