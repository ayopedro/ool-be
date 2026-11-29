import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { isEmail, matches, maxLength } from 'class-validator';
import { PrismaClient } from '../src/generated/prisma/client';
import { env } from '../src/config/env';
import {
  PASSWORD_COMPLEXITY_MESSAGE,
  PASSWORD_HASH_OPTIONS,
  PASSWORD_PATTERN,
} from '../src/auth/auth.constants';
import { isKnownScope, SCOPE_NAMES } from '../src/auth/scope-catalog';
import { isCommonPassword } from '../src/auth/password-policy';
import { createBootstrapAdmin } from './super-admin';

async function bootstrap() {
  const email = env.require('BOOTSTRAP_ADMIN_EMAIL').trim().toLowerCase();
  const password = env.require('BOOTSTRAP_ADMIN_PASSWORD');
  const scopes = [
    ...new Set(
      env
        .require('BOOTSTRAP_ADMIN_SCOPES')
        .split(',')
        .map((scope) => scope.trim())
        .filter(Boolean),
    ),
  ];
  if (
    !isEmail(email) ||
    !maxLength(password, 1024) ||
    !matches(password, PASSWORD_PATTERN) ||
    isCommonPassword(password) ||
    !scopes.length
  ) {
    throw new Error(
      `A valid email, at least one scope and a password of at most 1024 characters are required. ${PASSWORD_COMPLEXITY_MESSAGE}, and must not be a common password.`,
    );
  }

  const unknownScopes = scopes.filter((scope) => !isKnownScope(scope));
  if (unknownScopes.length) {
    throw new Error(
      `Unknown scope(s) in BOOTSTRAP_ADMIN_SCOPES: ${unknownScopes.join(', ')}. Valid scopes: ${SCOPE_NAMES.join(', ')}`,
    );
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.require('DATABASE_URL') }),
  });
  try {
    const passwordHash = await argon2.hash(password, PASSWORD_HASH_OPTIONS);
    await createBootstrapAdmin(prisma, email, passwordHash, scopes);
    console.log('Admin created.');
  } finally {
    await prisma.$disconnect();
  }
}

bootstrap().catch((error: unknown) => {
  console.error('Admin bootstrap failed', error);
  process.exitCode = 1;
});
