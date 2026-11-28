import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import {
  isEmail,
  isStrongPassword,
  maxLength,
  minLength,
} from 'class-validator';
import { PrismaClient } from '../src/generated/prisma/client';
import { env } from '../src/config/env';
import {
  PASSWORD_HASH_OPTIONS,
  PASSWORD_STRENGTH_OPTIONS,
} from '../src/auth/auth.constants';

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
    !minLength(password, 12) ||
    !maxLength(password, 1024) ||
    !isStrongPassword(password, PASSWORD_STRENGTH_OPTIONS) ||
    !scopes.length
  ) {
    throw new Error(
      'A valid email, password of 12-1024 characters with ASCII uppercase, ASCII lowercase, a digit and a supported symbol, and at least one scope are required',
    );
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.require('DATABASE_URL') }),
  });
  try {
    const passwordHash = await argon2.hash(password, PASSWORD_HASH_OPTIONS);
    await prisma.$transaction(
      async (tx) => {
        const existingAdmin = await tx.user.findFirst({
          where: { role: { name: 'admin' } },
          select: { id: true },
        });
        if (existingAdmin) throw new Error('An admin user already exists');

        const role = await tx.role.upsert({
          where: { name: 'admin' },
          update: {},
          create: { name: 'admin' },
        });
        const scopeIds = [];
        for (const name of scopes) {
          const scope = await tx.scope.upsert({
            where: { name },
            update: {},
            create: { name },
            select: { id: true },
          });
          scopeIds.push({ id: scope.id });
        }
        await tx.role.update({
          where: { id: role.id },
          data: { scopes: { set: scopeIds } },
        });
        await tx.user.create({
          data: { email, passwordHash, roleId: role.id },
        });
      },
      { isolationLevel: 'Serializable' },
    );
    console.log('Admin created.');
  } finally {
    await prisma.$disconnect();
  }
}

bootstrap().catch((error: unknown) => {
  console.error('Admin bootstrap failed', error);
  process.exitCode = 1;
});
