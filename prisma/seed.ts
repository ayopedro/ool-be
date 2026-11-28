import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { env } from '../src/config/env';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.require('DATABASE_URL') }),
});

async function seed() {
  for (const name of ['member', 'admin']) {
    await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
  for (const name of [
    'access:read',
    'access:manage',
    'audit:read',
    'departments:view',
    'departments:create',
    'departments:edit',
    'departments:archive',
    'departments:manage-members',
    'member:read',
    'member:edit',
    'member:manage',
    'groups:write',
    'groups:members:read',
    'groups:members:write',
    'events:write',
    'announcements:write',
    'manuals:manage',
    'newsletter:send',
    'email-settings:manage',
    'counselling:read',
    'feedback:read',
    'testimonies:moderate',
  ]) {
    await prisma.scope.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
}

seed()
  .catch((error: unknown) => {
    console.error('Failed to seed the database', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
