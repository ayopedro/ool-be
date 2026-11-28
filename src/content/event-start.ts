import { BadRequestException } from '@nestjs/common';

function localDateTime(start: Date, timezone: string): string {
  if (/^[+-]/.test(timezone)) {
    throw new BadRequestException('Invalid start timezone');
  }
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  } catch (error) {
    if (error instanceof RangeError)
      throw new BadRequestException('Invalid start timezone');
    throw error;
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(start).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function validateEventStart(
  date: string,
  start: Date | null,
  timezone: string | null,
  submittedStart?: string | null,
) {
  if ((start === null) !== (timezone === null)) {
    throw new BadRequestException(
      'startsAt and startTimezone must be set or cleared together',
    );
  }
  if (start === null || timezone === null) return;
  const local = localDateTime(start, timezone);
  if (local.slice(0, 10) !== date) {
    throw new BadRequestException(
      'Event date must match its start date in the selected timezone',
    );
  }
  if (submittedStart) {
    const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?/.exec(
      submittedStart,
    );
    if (!match || `${match[1]}:${match[2] ?? '00'}` !== local) {
      throw new BadRequestException(
        'Start offset does not match the selected timezone',
      );
    }
  }
}
