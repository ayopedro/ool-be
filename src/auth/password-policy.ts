import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  Matches,
  MaxLength,
  ValidateBy,
  type ValidationOptions,
} from 'class-validator';
import {
  PASSWORD_COMPLEXITY_MESSAGE,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PATTERN,
} from './auth.constants';
import { COMMON_PASSWORDS } from './common-passwords';

export const COMMON_PASSWORD_MESSAGE =
  'This password is too common. Choose something harder to guess.';

/** Matches case-insensitively and ignores trailing punctuation, so "Password1!" counts as "password1". */
export function isCommonPassword(value: string): boolean {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[!@#$%^&*.,?_+-]+$/u, '');
  return COMMON_PASSWORDS.has(normalized);
}

export function IsNotCommonPassword(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isNotCommonPassword',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && !isCommonPassword(value),
        defaultMessage: () => COMMON_PASSWORD_MESSAGE,
      },
    },
    options,
  );
}

/** A new password: long enough, has a letter and a number, and isn't common. */
export function StrongPassword() {
  return applyDecorators(
    ApiProperty({
      description: PASSWORD_COMPLEXITY_MESSAGE,
      minLength: PASSWORD_MIN_LENGTH,
      maxLength: 1024,
    }),
    IsString(),
    MaxLength(1024),
    Matches(PASSWORD_PATTERN, { message: PASSWORD_COMPLEXITY_MESSAGE }),
    IsNotCommonPassword(),
  );
}
