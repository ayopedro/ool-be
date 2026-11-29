import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { env } from '../src/config/env';
import { departments, groups } from './directory-seed';
import { randomUUID } from 'node:crypto';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.require('DATABASE_URL') }),
});

async function seed() {
  const unsluggedGroups = await prisma.group.findMany({
    where: { slug: null, name: { in: groups.map((group) => group.name) } },
    select: { id: true, name: true },
  });
  if (unsluggedGroups.length) {
    throw new Error(
      `Reconcile existing groups before seeding: ${unsluggedGroups
        .map(({ id, name }) => `${name} (${id})`)
        .join(', ')}. See README.md for recovery instructions.`,
    );
  }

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
    'bulletins:write',
    'fellowships:create',
    'manuals:manage',
    'newsletter:send',
    'email-settings:manage',
    'livestream:manage',
    'counselling:read',
    'feedback:read',
    'testimonies:moderate',
    'helpbank:moderate',
  ]) {
    await prisma.scope.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
  for (const group of groups) {
    await prisma.group.upsert({
      where: { slug: group.slug },
      update: {},
      create: { ...group, leader: '' },
    });
  }
  for (const department of departments) {
    await prisma.department.upsert({
      where: { slug: department.slug },
      update: {},
      create: {
        ...department,
        id: randomUUID(),
        leaderName: '',
        isPublic: true,
      },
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
