import { BadRequestException } from '@nestjs/common';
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
