import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { GroupsService } from './groups.service';

function setup(leader: unknown) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    group: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ id: 'g1', access: 'open', isPrivate: false }),
      update: vi.fn().mockResolvedValue({ id: 'g1' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    member: {
      findFirst: vi.fn().mockResolvedValue(leader),
      findUnique: vi.fn().mockResolvedValue({ user: { isSuperAdmin: false } }),
    },
    groupMember: {
      createMany: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    groupJoinRequest: { deleteMany: vi.fn() },
  };
  const prisma = {
    $transaction: (work: (client: typeof tx) => unknown) => work(tx),
  };
  return { tx, groups: new GroupsService(prisma as unknown as PrismaService) };
}

describe('group leaders', () => {
  it('makes one of its members the leader, without adding anyone', async () => {
    const { groups, tx } = setup({ firstName: 'Ada', lastName: 'Bello' });
    await groups.update('g1', { leaderMemberId: 'm1' });
    expect(tx.member.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'm1',
      groups: { some: { groupId: 'g1' } },
    });
    expect(tx.groupMember.createMany).not.toHaveBeenCalled();
    expect(tx.group.update.mock.calls[0][0].data).toMatchObject({
      leaderMemberId: 'm1',
      leader: 'Ada Bello',
    });
  });

  it('refuses someone who isn’t in the group', async () => {
    const { groups, tx } = setup(null);
    await expect(
      groups.update('g1', { leaderMemberId: 'm9' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.group.update).not.toHaveBeenCalled();
  });

  it('stops someone leading when they’re removed from the group', async () => {
    const { groups, tx } = setup(null);
    await groups.removeMember('g1', 'm1');
    expect(tx.group.updateMany).toHaveBeenCalledWith({
      where: { id: 'g1', leaderMemberId: 'm1' },
      data: { leaderMemberId: null },
    });
  });
});
