import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { DepartmentsService } from '../departments/departments.service';
import { GroupsService } from '../groups/groups.service';
import {
  addOwnersToCommunity,
  addOwnerToCommunities,
} from './owner-memberships';

function setup() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    member: {
      findMany: vi.fn().mockResolvedValue([{ id: 'owner' }]),
      findUnique: vi
        .fn()
        .mockResolvedValue({ id: 'owner', user: { isSuperAdmin: true } }),
    },
    group: {
      findFirst: vi.fn().mockResolvedValue({ id: 'g' }),
      findMany: vi.fn().mockResolvedValue([{ id: 'g' }]),
    },
    department: { findMany: vi.fn().mockResolvedValue([{ id: 'd' }]) },
    fellowship: { findMany: vi.fn().mockResolvedValue([{ id: 'f' }]) },
    groupMember: { createMany: vi.fn(), deleteMany: vi.fn() },
    departmentMembership: { createMany: vi.fn(), deleteMany: vi.fn() },
    fellowshipMembership: { createMany: vi.fn() },
    groupJoinRequest: { deleteMany: vi.fn() },
    departmentJoinRequest: { deleteMany: vi.fn() },
    fellowshipMembershipRequest: { deleteMany: vi.fn() },
  };
  const prisma = {
    $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaService;
  return { tx, prisma, client: tx as unknown as Prisma.TransactionClient };
}

describe('account owner memberships', () => {
  it.each([
    ['group', 'groupMember', 'groupId'],
    ['department', 'departmentMembership', 'departmentId'],
    ['fellowship', 'fellowshipMembership', 'fellowshipId'],
  ] as const)(
    'adds the owner when a %s is created',
    async (kind, table, field) => {
      const { tx, client } = setup();
      await addOwnersToCommunity(client, kind, 'community');
      expect(tx[table].createMany).toHaveBeenCalledWith({
        data: [{ [field]: 'community', memberId: 'owner' }],
        skipDuplicates: true,
      });
    },
  );

  it('enrols a newly confirmed owner in existing communities and clears requests', async () => {
    const { tx, client } = setup();
    await addOwnerToCommunities(client, 'user');
    expect(tx.groupMember.createMany).toHaveBeenCalledWith({
      data: [{ groupId: 'g', memberId: 'owner' }],
      skipDuplicates: true,
    });
    expect(tx.departmentMembership.createMany).toHaveBeenCalledWith({
      data: [{ departmentId: 'd', memberId: 'owner' }],
      skipDuplicates: true,
    });
    expect(tx.fellowshipMembership.createMany).toHaveBeenCalledWith({
      data: [{ fellowshipId: 'f', memberId: 'owner' }],
      skipDuplicates: true,
    });
    expect(tx.fellowshipMembershipRequest.deleteMany).toHaveBeenCalledWith({
      where: { memberId: 'owner' },
    });
  });

  it('blocks leaving or removal of the owner from a group', async () => {
    const { tx, prisma } = setup();
    const groups = new GroupsService(prisma);
    await expect(groups.leave('g', 'user')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(groups.removeMember('g', 'owner')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.groupMember.deleteMany).not.toHaveBeenCalled();
  });

  it('blocks removal of the owner from a department', async () => {
    const { tx, prisma } = setup();
    tx.$queryRaw.mockResolvedValue([{ archived: false }]);
    const departments = new DepartmentsService(prisma);
    await expect(departments.removeMember('d', 'owner')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.departmentMembership.deleteMany).not.toHaveBeenCalled();
  });
});
