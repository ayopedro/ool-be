import { BadRequestException } from '@nestjs/common';
import { AgeBand } from '../generated/prisma/enums';

export function parseDateOfBirth(
  value: string | null,
  label = 'Date of birth',
): Date | null {
  if (value === null) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() < 1 ||
    date.toISOString().slice(0, 10) !== value ||
    value > new Date().toISOString().slice(0, 10)
  ) {
    throw new BadRequestException(
      `${label} must be a valid past or current date`,
    );
  }
  return date;
}

export function ageBandFor(
  dateOfBirth: Date | null,
  now: Date,
): AgeBand | null {
  if (!dateOfBirth) return null;
  let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  if (
    now.getUTCMonth() < dateOfBirth.getUTCMonth() ||
    (now.getUTCMonth() === dateOfBirth.getUTCMonth() &&
      now.getUTCDate() < dateOfBirth.getUTCDate())
  ) {
    age--;
  }
  if (age < 18) return AgeBand.UNDER_18;
  if (age < 25) return AgeBand.AGE_18_24;
  if (age < 35) return AgeBand.AGE_25_34;
  if (age < 45) return AgeBand.AGE_35_44;
  if (age < 55) return AgeBand.AGE_45_54;
  return AgeBand.AGE_55_PLUS;
}
