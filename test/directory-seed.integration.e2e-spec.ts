import { PrismaPg } from '@prisma/adapter-pg';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('directory seed with PostgreSQL', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('stops before seeding when an unslugged group needs reconciliation', async () => {
    const existing = await prisma.group.create({
      data: {
        name: 'Priest of the Lord',
        tagline: 'Existing',
        description: 'Existing',
        leader: '',
        activities: '',
        access: 'closed',
      },
    });
    try {
      const result = spawnSync(
        process.execPath,
        ['--import', 'tsx', 'prisma/seed.ts'],
        {
          cwd: process.cwd(),
          env: { ...process.env, DATABASE_URL: databaseUrl },
          encoding: 'utf8',
        },
      );
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(existing.id);
      expect(result.stderr).toContain('Reconcile existing groups');
      expect(
        await prisma.group.findUnique({ where: { id: existing.id } }),
      ).toMatchObject({
        slug: null,
        access: 'closed',
        tagline: 'Existing',
      });
    } finally {
      await prisma.group.delete({ where: { id: existing.id } });
    }
  });
});
