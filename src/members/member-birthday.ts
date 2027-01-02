import { BadRequestException } from '@nestjs/common';
import { AgeBand } from '../generated/prisma/enums';
import { ageBandFor } from './member-age';

/**
 * Members keep no year of birth: only their birthday (day and month) and the age range they
 * chose, with the day they chose it so the range can move on as the years pass.
 */

/** "MM-DD", checked against a leap year so 29 February is allowed. */
export function parseBirthday(value: string | null) {
  if (value === null) return { birthMonth: null, birthDay: null };
  const match = /^(\d{2})-(\d{2})$/.exec(value);
  const month = Number(match?.[1]);
  const day = Number(match?.[2]);
  const date = new Date(Date.UTC(2000, month - 1, day));
  if (!match || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    throw new BadRequestException('Birthday must be a valid day and month');
  return { birthMonth: month, birthDay: day };
}

export function formatBirthday(row: {
  birthMonth: number | null;
  birthDay: number | null;
}) {
  if (!row.birthMonth || !row.birthDay) return null;
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(row.birthMonth)}-${pad(row.birthDay)}`;
}

export function utcDay(now: Date) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/** The youngest and oldest age in each range; accounts start at 15. */
const RANGES: Record<Exclude<AgeBand, 'AGE_55_PLUS'>, [number, number]> = {
  UNDER_18: [15, 17],
  AGE_18_24: [18, 24],
  AGE_25_34: [25, 34],
  AGE_35_44: [35, 44],
  AGE_45_54: [45, 54],
};

function wholeYearsBetween(from: Date, to: Date) {
  let years = to.getUTCFullYear() - from.getUTCFullYear();
  if (
    to.getUTCMonth() < from.getUTCMonth() ||
    (to.getUTCMonth() === from.getUTCMonth() &&
      to.getUTCDate() < from.getUTCDate())
  )
    years--;
  return Math.max(0, years);
}

/**
 * The range a member is in now, moved on from the one they chose by the years since: estimated
 * from the middle of that range, so it's approximate near the edges.
 */
export function currentAgeBand(
  band: AgeBand | null,
  setOn: Date | null,
  now: Date,
): AgeBand | null {
  if (!band || !setOn || band === AgeBand.AGE_55_PLUS) return band;
  const [youngest, oldest] = RANGES[band];
  const age = Math.floor(
    (youngest + oldest + 1) / 2 + wholeYearsBetween(setOn, now),
  );
  const born = new Date(Date.UTC(now.getUTCFullYear() - age, 0, 1));
  return ageBandFor(born, new Date(Date.UTC(now.getUTCFullYear(), 0, 1)));
}

/** From a full date an older app sent: keeps the birthday and range, never the year. */
export function withoutYear(dateOfBirth: Date | null, now: Date) {
  if (!dateOfBirth)
    return {
      birthMonth: null,
      birthDay: null,
      ageBand: null,
      ageBandSetOn: null,
    };
  return {
    birthMonth: dateOfBirth.getUTCMonth() + 1,
    birthDay: dateOfBirth.getUTCDate(),
    ageBand: ageBandFor(dateOfBirth, now),
    ageBandSetOn: utcDay(now),
  };
}
