import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { env } from '../src/config/env';
import { seedHymns } from './hymn-seed';
import { SCOPE_NAMES } from '../src/auth/scope-catalog';
import {
  addOwnerToCommunities,
  lockOwnerMemberships,
} from '../src/members/owner-memberships';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.require('DATABASE_URL') }),
});

async function seed() {
  for (const name of ['member', 'worker', 'admin']) {
    await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
  for (const name of SCOPE_NAMES) {
    await prisma.scope.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  await seedHymns(prisma);

  // The account owner belongs to every group, department and fellowship, including new ones.
  const owners = await prisma.user.findMany({
    where: { isSuperAdmin: true, member: { isNot: null } },
    select: { id: true },
  });
  for (const owner of owners) {
    await prisma.$transaction(
      async (tx) => {
        await lockOwnerMemberships(tx);
        await addOwnerToCommunities(tx, owner.id);
      },
      { isolationLevel: 'Serializable' },
    );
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
