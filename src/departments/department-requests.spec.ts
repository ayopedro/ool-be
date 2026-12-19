import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { DepartmentsService } from './departments.service';

const user = {
  id: 'user-1',
  roles: [
    { name: 'member', scopes: [] },
    { name: 'worker', scopes: [] },
  ],
} as unknown as AuthenticatedUser;

function setup(department: Record<string, unknown> | null) {
  const membership = vi.fn().mockResolvedValue(undefined);
  const upsert = vi.fn().mockResolvedValue({});
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'member-1',
        firstName: 'Ada',
        lastName: 'Bello',
        userId: 'user-2',
        user: { roles: [{ name: 'member' }] },
      }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([{ id: 'admin-1' }]),
      update: vi.fn().mockResolvedValue({}),
    },
    department: { findFirst: vi.fn().mockResolvedValue(department) },
    departmentMembership: { findFirst: vi.fn().mockResolvedValue(null) },
    departmentJoinRequest: {
      upsert,
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const service = new DepartmentsService(
    prisma as unknown as PrismaService,
    { membership } as unknown as NotificationsService,
  );
  return { service, membership, upsert, prisma };
}

describe('department join requests', () => {
  it('lets a member who isn’t a worker yet ask, and tells the admins when there’s no leader', async () => {
    const { service, membership, upsert } = setup({
      name: 'Choir',
      leaderUserId: null,
      leader: null,
      memberships: [],
    });
    const member = { ...user, roles: [{ name: 'member', scopes: [] }] };
    await expect(service.requestToJoin(member, 'd1')).resolves.toMatchObject({
      status: 'pending',
    });
    expect(upsert).toHaveBeenCalled();
    expect(membership).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: 'admin-1' }),
    );
  });

  it('makes someone a worker when they join, however they were added', async () => {
    const { service, prisma } = setup(null);
    Object.assign(prisma, { $transaction: vi.fn().mockResolvedValue({}) });
    Object.assign(prisma.department, {
      findUnique: vi.fn().mockResolvedValue({ name: 'Choir' }),
    });
    await service.addMember('d1', 'member-1');
    // One account type each: worker takes the place of member.
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-2' },
      data: { roles: { set: [{ name: 'worker' }] } },
    });

    // Workers stay workers, and admins and owners aren't demoted.
    for (const user of [
      { roles: [{ name: 'worker' }] },
      { roles: [{ name: 'admin' }] },
      { isSuperAdmin: true, roles: [] },
    ]) {
      prisma.member.findUnique.mockResolvedValue({
        userId: 'user-2',
        user,
      } as never);
      prisma.user.update.mockClear();
      await service.addMember('d1', 'member-1');
      expect(prisma.user.update).not.toHaveBeenCalled();
    }
  });

  it('adds someone when the leader approves them', async () => {
    const { service } = setup({
      id: 'd1',
      name: 'Choir',
      leaderUserId: 'user-1',
      leader: null,
    });
    const addMember = vi
      .spyOn(service, 'addMember')
      .mockResolvedValue({} as never);
    await service.approveRequest(user, 'd1', 'member-1');
    expect(addMember).toHaveBeenCalledWith('d1', 'member-1', expect.anything());
  });

  it('records the request and tells the leader', async () => {
    const { service, membership, upsert } = setup({
      name: 'Choir',
      leaderUserId: 'leader-user',
      leader: null,
      memberships: [],
    });
    await expect(service.requestToJoin(user, 'd1')).resolves.toMatchObject({
      status: 'pending',
    });
    expect(upsert).toHaveBeenCalled();
    expect(membership).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'leader-user',
        kind: 'DEPARTMENT',
      }),
    );
  });

  it('refuses people who are already members', async () => {
    const { service } = setup({
      name: 'Choir',
      leaderUserId: null,
      leader: null,
      memberships: [{ memberId: 'member-1' }],
    });
    await expect(service.requestToJoin(user, 'd1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('only lets the leader or member managers see requests', async () => {
    const { service } = setup({
      id: 'd1',
      name: 'Choir',
      leaderUserId: 'someone-else',
      leader: null,
    });
    await expect(service.requests(user, 'd1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
