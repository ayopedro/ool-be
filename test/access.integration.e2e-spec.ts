import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../src/access/access.service';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { effectiveScopes } from '../src/auth/authenticated-request';

const databaseUrl = process.env.TEST_DATABASE_URL;
const suffix = randomUUID();

describe.skipIf(!databaseUrl)('permission profiles with PostgreSQL', () => {
  let prisma: PrismaService;
  let service: AccessService;
  let managerId: string;
  let targetId: string;
  let profileId: string;
  let scopeId: string;
  const lookupIds: string[] = [];

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    prisma = new PrismaService(
      new ConfigService<AppConfig, true>(configuration()),
    );
    service = new AccessService(prisma);
    const adminRole = await prisma.role.upsert({
      where: { name: 'admin' },
      create: { name: 'admin' },
      update: {},
    });
    await prisma.role.upsert({
      where: { name: 'member' },
      create: { name: 'member' },
      update: {},
    });
    const management = await prisma.scope.upsert({
      where: { name: 'access:manage' },
      create: { name: 'access:manage' },
      update: {},
    });
    const scope = await prisma.scope.create({
      data: { name: `test:${suffix}` },
    });
    scopeId = scope.id;
    const managerProfile = await prisma.permissionProfile.create({
      data: {
        name: `manager-${suffix}`,
        scopes: { connect: [{ id: management.id }, { id: scope.id }] },
      },
    });
    const manager = await prisma.user.create({
      data: {
        email: `manager-${suffix}@example.test`,
        roles: { connect: { id: adminRole.id } },
        permissionProfileId: managerProfile.id,
        emailVerified: true,
      },
    });
    managerId = manager.id;
    const target = await prisma.user.create({
      data: {
        email: `target-${suffix}@example.test`,
        roles: { connect: { id: adminRole.id } },
        emailVerified: true,
      },
    });
    targetId = target.id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({
      where: {
        id: { in: [managerId, targetId, ...lookupIds].filter(Boolean) },
      },
    });
    await prisma.permissionProfile.deleteMany({
      where: { name: { endsWith: suffix } },
    });
    if (scopeId) await prisma.scope.deleteMany({ where: { id: scopeId } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it('searches and paginates account identities without exposing other fields', async () => {
    const role = await prisma.role.findUniqueOrThrow({
      where: { name: 'member' },
    });
    const marker = suffix.replace(/-/g, '');
    const named = await prisma.user.create({
      data: {
        email: `a-${marker}@example.test`,
        roles: { connect: { id: role.id } },
        isActive: false,
        member: { create: { firstName: `Alice${marker}`, lastName: 'Smith' } },
      },
    });
    lookupIds.push(named.id);
    const noProfile = await prisma.user.create({
      data: {
        email: `b-${marker}@example.test`,
        roles: { connect: { id: role.id } },
      },
    });
    lookupIds.push(noProfile.id);
    const page = await service.users({ search: marker, page: 1, pageSize: 1 });
    expect(page).toEqual({
      data: [
        {
          id: named.id,
          email: named.email,
          firstName: `Alice${marker}`,
          lastName: 'Smith',
        },
      ],
      total: 2,
      page: 1,
      pageSize: 1,
      totalPages: 2,
    });
    expect(
      (await service.users({ search: marker, page: 2, pageSize: 1 })).data,
    ).toEqual([
      {
        id: noProfile.id,
        email: noProfile.email,
        firstName: null,
        lastName: null,
      },
    ]);
    expect(
      (
        await service.users({
          search: `sMiTh ALICE${marker}`,
          page: 1,
          pageSize: 20,
        })
      ).data,
    ).toEqual(page.data);
    expect(
      (await service.users({ search: `%${marker}`, page: 1, pageSize: 20 }))
        .total,
    ).toBe(0);
    expect(
      (await service.users({ search: `_${marker}`, page: 1, pageSize: 20 }))
        .total,
    ).toBe(0);
  });

  it('creates a profile, applies its scopes to an admin, and clears it on demotion', async () => {
    const profile = await service.create(managerId, {
      name: `profile-${suffix}`,
      scopeIds: [scopeId],
    });
    profileId = profile.id;
    await service.assign(managerId, targetId, {
      role: 'admin',
      permissionProfileId: profileId,
    });
    const target = await prisma.user.findUniqueOrThrow({
      where: { id: targetId },
      select: {
        id: true,
        email: true,
        isActive: true,
        emailVerified: true,
        tokenVersion: true,
        member: { select: { firstName: true, lastName: true } },
        roles: { select: { name: true, scopes: { select: { name: true } } } },
        permissionProfile: { select: { scopes: { select: { name: true } } } },
      },
    });
    expect(effectiveScopes(target)).toEqual([{ name: `test:${suffix}` }]);
    await expect(service.remove(managerId, profileId)).rejects.toThrow(
      'Profile is assigned',
    );
    await service.assign(managerId, targetId, { role: 'member' });
    const demoted = await prisma.user.findUniqueOrThrow({
      where: { id: targetId },
      include: { roles: true },
    });
    expect(demoted.roles.map((role) => role.name)).toEqual(['member']);
    expect(demoted.permissionProfileId).toBeNull();
    await service.remove(managerId, profileId);
  });

  it('prevents concurrent demotions from removing the last admin', async (context) => {
    if (
      (await prisma.user.count({
        where: { roles: { some: { name: 'admin' } } },
      })) !== 1
    )
      context.skip();
    const manager = await prisma.user.findUniqueOrThrow({
      where: { id: managerId },
      include: { roles: { select: { id: true } } },
    });
    await prisma.user.update({
      where: { id: targetId },
      data: {
        roles: { set: manager.roles },
        permissionProfileId: manager.permissionProfileId,
      },
    });
    const results = await Promise.allSettled([
      service.assign(managerId, targetId, { role: 'member' }),
      service.assign(targetId, managerId, { role: 'member' }),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      await prisma.user.count({
        where: { roles: { some: { name: 'admin' } } },
      }),
    ).toBe(1);
  });
});
