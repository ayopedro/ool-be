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

export const PASSWORD_COMPLEXITY =
  /^(?=[\s\S]*\p{Lu})(?=[\s\S]*\p{Ll})(?=[\s\S]*\p{Nd})(?=[\s\S]*[^\p{L}\p{N}\s])[\s\S]*$/u;
export const PASSWORD_COMPLEXITY_MESSAGE =
  'Password must include an uppercase letter, a lowercase letter, a number, and a symbol';

export const PASSWORD_HASH_OPTIONS = {
  type: argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
} satisfies HashOptions;
