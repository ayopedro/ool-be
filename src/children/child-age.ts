import { BadRequestException } from '@nestjs/common';
import { ChildAgeBand } from '../generated/prisma/enums';
import { utcDay } from '../members/member-birthday';
import { parseDateOfBirth } from '../members/member-age';

/** The youngest age someone can have their own account. */
export const MIN_ACCOUNT_AGE = 15;

/** Children can be added to a parent's profile until they turn 18. */
export const CHILD_MAX_AGE = 18;

/** Whole years between `dateOfBirth` and `now` (UTC). */
export function ageOn(dateOfBirth: Date, now: Date): number {
  let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  if (
    now.getUTCMonth() < dateOfBirth.getUTCMonth() ||
    (now.getUTCMonth() === dateOfBirth.getUTCMonth() &&
      now.getUTCDate() < dateOfBirth.getUTCDate())
  )
    age--;
  return age;
}

/** A child's date of birth: a real past date, and under 18 today. */
export function parseChildDateOfBirth(value: string, now = new Date()): Date {
  const date = parseDateOfBirth(value) as Date;
  if (ageOn(date, now) >= CHILD_MAX_AGE)
    throw new BadRequestException(
      `Children can be added until they turn ${CHILD_MAX_AGE}`,
    );
  return date;
}

/** Rejects a member's own date of birth if they'd be too young to have an account. */
export function assertOldEnoughForAccount(
  dateOfBirth: Date | null,
  now = new Date(),
) {
  if (dateOfBirth && ageOn(dateOfBirth, now) < MIN_ACCOUNT_AGE)
    throw new BadRequestException(
      `You need to be ${MIN_ACCOUNT_AGE} or older to have an account. A parent can add you to their profile instead.`,
    );
}

/** The youngest and oldest age in each range. */
const CHILD_RANGES: Record<ChildAgeBand, [number, number]> = {
  UNDER_5: [0, 4],
  AGE_5_10: [5, 10],
  AGE_11_14: [11, 14],
  AGE_15_17: [15, 17],
};

/** The range for an age, or null from 18. */
export function childBandForAge(age: number): ChildAgeBand | null {
  for (const band of Object.keys(CHILD_RANGES) as ChildAgeBand[]) {
    const [youngest, oldest] = CHILD_RANGES[band];
    if (age >= youngest && age <= oldest) return band;
  }
  return null;
}

/** The age a range stands for: its middle, rounded down. */
function middleAge(band: ChildAgeBand) {
  const [youngest, oldest] = CHILD_RANGES[band];
  return Math.floor((youngest + oldest + 1) / 2);
}

/**
 * The range a child is in now, moved on from the one a guardian chose by the years since:
 * estimated from the middle of that range, so approximate near the edges. Null once they're
 * past 15–17: grown up.
 */
export function currentChildBand(
  band: ChildAgeBand | null,
  setOn: Date | null,
  now: Date,
): ChildAgeBand | null {
  if (!band) return null;
  return childBandForAge(middleAge(band) + (setOn ? ageOn(setOn, now) : 0));
}

/**
 * From a full date of birth: the birthday, and a range chosen on a day that makes the range
 * move on as it would have. Used to convert dates of birth, and from older apps.
 */
export function childWithoutYear(dateOfBirth: Date, now: Date) {
  const age = ageOn(dateOfBirth, now);
  const band = childBandForAge(Math.min(age, 17)) as ChildAgeBand;
  // Date the choice back (or ahead) by however far their age is from the middle of the range.
  const today = utcDay(now);
  const setOn = new Date(today);
  setOn.setUTCFullYear(today.getUTCFullYear() - (age - middleAge(band)));
  return {
    birthMonth: dateOfBirth.getUTCMonth() + 1,
    birthDay: dateOfBirth.getUTCDate(),
    ageBand: band,
    ageBandSetOn: setOn,
  };
}
