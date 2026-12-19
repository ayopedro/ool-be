import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import { DepartmentsService } from './departments.service';

const member = {
  id: 'u1',
  roles: [{ name: 'member', scopes: [] }],
} as AuthenticatedUser;
const worker = {
  ...member,
  roles: [...member.roles, { name: 'worker', scopes: [] }],
};

function setup(isMember: boolean) {
  const department = {
    leaderUserId: null,
    leader: null,
    memberships: isMember ? [{ memberId: 'm1' }] : [],
  };
  return new DepartmentsService({
    department: { findFirst: vi.fn().mockResolvedValue(department) },
    departmentMembership: { findFirst: vi.fn().mockResolvedValue(null) },
  } as unknown as PrismaService);
}

describe('worker department rota access', () => {
  it('allows a worker member to save, but not delete a rota', async () => {
    await expect(
      setup(true).requireRosterManager(worker, 'd1', true),
    ).resolves.toBeDefined();
    await expect(
      setup(true).requireRosterManager(worker, 'd1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup(false).requireRosterManager(worker, 'd1', true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup(true).requireRosterManager(member, 'd1', true),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('public departments', () => {
  it('lists every active department without filtering by the old visibility flag', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new DepartmentsService({
      department: { findMany },
    } as unknown as PrismaService);
    await service.listPublic();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { archived: false } }),
    );
  });
});
