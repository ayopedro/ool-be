import { ValidateBy, type ValidationOptions } from 'class-validator';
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
