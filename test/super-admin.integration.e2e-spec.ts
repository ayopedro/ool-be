import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  confirmExistingBootstrapAdmin,
  createBootstrapAdmin,
} from '../prisma/super-admin';

const databaseUrl = process.env.TEST_SUPER_ADMIN_DATABASE_URL;
const suffix = randomUUID();
const email = (name: string) => `${name}-${suffix}@example.test`;

describe.skipIf(!databaseUrl)('super admin bootstrap with PostgreSQL', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl! }),
    });
    const scopes = await prisma.scope.findMany({ select: { name: true } });
    if (
      (await prisma.user.count()) !== 0 ||
      (await prisma.role.count()) !== 0 ||
      scopes.some((scope) => scope.name !== 'feedback:read')
    ) {
      throw new Error(
        'Use a dedicated super-admin test database with no users, roles, or non-migration scopes',
      );
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('creates exactly one bootstrap super admin under concurrent initialization', async () => {
    const results = await Promise.allSettled([
      createBootstrapAdmin(prisma, email('first'), 'hash', ['access:manage']),
      createBootstrapAdmin(prisma, email('second'), 'hash', ['access:manage']),
    ]);
    expect(results, 'one bootstrap must succeed').toEqual([
      expect.anything(),
      expect.anything(),
    ]);
    const successes = results.filter((result) => result.status === 'fulfilled');
    if (successes.length === 0)
      throw new AggregateError(
        results
          .filter((result) => result.status === 'rejected')
          .map((result) => result.reason),
        'Both bootstrap attempts failed',
      );
    expect(successes).toHaveLength(1);
    const superAdmin = await prisma.user.findFirstOrThrow({
      where: { isSuperAdmin: true },
    });
    expect(superAdmin.emailVerified).toBe(true);
    expect(await prisma.user.count({ where: { isSuperAdmin: true } })).toBe(1);
    await expect(
      createBootstrapAdmin(prisma, email('third'), 'hash', ['access:manage']),
    ).rejects.toThrow('An admin user already exists');
    await expect(
      prisma.user.create({
        data: {
          email: email('duplicate'),
          roles: { connect: { name: 'admin' } },
          isSuperAdmin: true,
        },
      }),
    ).rejects.toThrow();
    await prisma.user.delete({ where: { id: superAdmin.id } });
  });

  it('requires an explicitly identified existing admin and refuses replacement', async () => {
    const adminRole = await prisma.role.findUniqueOrThrow({
      where: { name: 'admin' },
    });
    const admin = await prisma.user.create({
      data: {
        email: email('original'),
        roles: { connect: { id: adminRole.id } },
        emailVerified: true,
      },
    });
    const other = await prisma.user.create({
      data: {
        email: email('other'),
        roles: { connect: { id: adminRole.id } },
        emailVerified: true,
      },
    });
    await expect(
      confirmExistingBootstrapAdmin(prisma, email('missing')),
    ).rejects.toThrow();
    expect(await prisma.user.count({ where: { isSuperAdmin: true } })).toBe(0);
    await confirmExistingBootstrapAdmin(prisma, admin.email);
    expect(
      await prisma.auditEvent.count({
        where: { userId: admin.id, action: 'confirm_bootstrap_super_admin' },
      }),
    ).toBe(1);
    await expect(
      confirmExistingBootstrapAdmin(prisma, other.email),
    ).rejects.toThrow('replacement is refused');
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: other.id } }))
        .isSuperAdmin,
    ).toBe(false);
  });
});
