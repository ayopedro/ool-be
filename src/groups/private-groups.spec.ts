import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import { GroupWallService } from './group-wall.service';
import { visibleGroups } from './group-visibility';
import { GroupsService } from './groups.service';

const member = {
  id: 'user-1',
  roles: [{ name: 'member', scopes: [] }],
} as AuthenticatedUser;
const worker = {
  ...member,
  roles: [...member.roles, { name: 'worker', scopes: [] }],
};
const admin = {
  ...member,
  roles: [{ name: 'admin', scopes: [{ name: 'groups:members:write' }] }],
};

describe('private groups', () => {
  it('limits directory queries to public groups and the viewer’s own groups', () => {
    expect(visibleGroups()).toEqual({ OR: [{ isPrivate: false }] });
    expect(visibleGroups(worker)).toEqual({
      OR: [
        { isPrivate: false },
        { members: { some: { member: { userId: 'user-1' } } } },
        { leaderMember: { userId: 'user-1' } },
      ],
    });
    expect(visibleGroups(admin)).toEqual({});
  });

  it('hides private walls from non-members even if the group was open', async () => {
    const group = {
      id: 'g1',
      access: 'open',
      isPrivate: true,
      members: [],
      leaderMember: null,
    };
    const prisma = {
      group: { findFirst: vi.fn().mockResolvedValue(group) },
    } as unknown as PrismaService;
    const walls = new GroupWallService(prisma, {} as never);
    await expect(walls.access(worker, 'g1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    group.members.push({ memberId: 'm1' } as never);
    await expect(walls.access(member, 'g1')).resolves.toMatchObject({
      isMember: true,
      isOpen: false,
      canView: true,
    });
  });

  it('prevents workers from joining a private group by guessing its ID', async () => {
    const tx = {
      group: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ isPrivate: true, access: 'open' }),
      },
    };
    const prisma = {
      $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;
    await expect(
      new GroupsService(prisma).join('g1', worker),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('makes a group closed and cancels pending requests when it becomes private', async () => {
    const tx = {
      $queryRaw: vi.fn(),
      group: {
        findFirst: vi
          .fn()
          .mockResolvedValue({
            id: 'g1',
            slug: 'group',
            access: 'open',
            isPrivate: false,
          }),
        update: vi
          .fn()
          .mockResolvedValue({ id: 'g1', isPrivate: true, access: 'closed' }),
      },
      groupJoinRequest: { deleteMany: vi.fn() },
      recognition: { updateMany: vi.fn() },
      auditEvent: { updateMany: vi.fn() },
    };
    const prisma = {
      $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;
    await new GroupsService(prisma).update('g1', {
      isPrivate: true,
      access: 'open',
    });
    expect(tx.groupJoinRequest.deleteMany).toHaveBeenCalledWith({
      where: { groupId: 'g1' },
    });
    expect(tx.recognition.updateMany).toHaveBeenCalledWith({
      where: { recipientType: 'GROUP', recipientId: 'g1' },
      data: { hiddenForPrivateGroup: true },
    });
    expect(tx.group.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isPrivate: true, access: 'closed' }),
      }),
    );
  });

  it('lets leaders and scoped admins add members, but rejects others', async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValue({
        isPrivate: true,
        leaderMember: { userId: 'leader' },
      });
    const service = new GroupsService({
      group: { findFirst },
    } as unknown as PrismaService);
    await expect(
      service.requireManager('g1', { ...member, id: 'leader' }),
    ).resolves.toBeUndefined();
    await expect(service.requireManager('g1', admin)).resolves.toBeUndefined();
    await expect(service.requireManager('g1', worker)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    findFirst.mockResolvedValue({ isPrivate: false, leaderMember: null });
    await expect(service.requireManager('g1', worker)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
