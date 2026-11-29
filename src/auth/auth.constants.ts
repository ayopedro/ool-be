import { argon2id } from 'argon2';
import type { HashOptions } from 'argon2';

export const AUTH_PURPOSE = {
  VERIFY_EMAIL: 'VERIFY_EMAIL',
  PASSWORD_RESET: 'PASSWORD_RESET',
} as const;
export type AuthPurpose = (typeof AUTH_PURPOSE)[keyof typeof AUTH_PURPOSE];

export const AUTH_TOKEN_TYPE = {
  ACCESS: 'access',
  REFRESH: 'refresh',
} as const;
export type AuthTokenType =
  (typeof AUTH_TOKEN_TYPE)[keyof typeof AUTH_TOKEN_TYPE];

export const ACCESS_TTL_SECONDS = 60 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
export const LOGIN_RATE_LIMIT = 5;
export const LOGIN_RATE_TTL_MS = 60_000;

export const PASSWORD_MIN_LENGTH = 8;
// Any characters are allowed. Length counts characters, not UTF-16 units, so an emoji counts once.
export const PASSWORD_PATTERN = new RegExp(
  `^(?=[\\s\\S]*\\p{L})(?=[\\s\\S]*\\p{N})[\\s\\S]{${PASSWORD_MIN_LENGTH},}$`,
  'u',
);
export const PASSWORD_COMPLEXITY_MESSAGE = `Password must be at least ${PASSWORD_MIN_LENGTH} characters and include at least one letter and one number`;

export const PASSWORD_HASH_OPTIONS = {
  type: argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
} satisfies HashOptions;
