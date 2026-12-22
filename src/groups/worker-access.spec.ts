import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import { GroupsService } from './groups.service';

const member = {
  id: 'u1',
  roles: [{ name: 'member', scopes: [] }],
} as AuthenticatedUser;
const worker = {
  ...member,
  roles: [...member.roles, { name: 'worker', scopes: [] }],
};

function setup(access: string, membership = false) {
  const tx = {
    group: {
      findFirst: vi.fn().mockResolvedValue({ access, leaderMember: null }),
    },
    member: { findUnique: vi.fn().mockResolvedValue({ id: 'm1' }) },
    groupMember: {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi
        .fn()
        .mockResolvedValue(membership ? { memberId: 'm1' } : null),
      create: vi.fn(),
    },
    groupJoinRequest: { upsert: vi.fn() },
  };
  const prisma = {
    ...tx,
    $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
  };
  return { service: new GroupsService(prisma as unknown as PrismaService), tx };
}

describe('worker group access', () => {
  it('lets anyone join open groups and ask to join closed ones', async () => {
    const open = setup('open');
    await expect(open.service.join('g1', member)).resolves.toEqual({
      status: 'member',
    });
    for (const access of ['closed', '']) {
      for (const who of [member, worker]) {
        const closed = setup(access);
        await expect(closed.service.join('g1', who)).resolves.toEqual({
          status: 'pending',
        });
        expect(closed.tx.groupMember.create).not.toHaveBeenCalled();
      }
    }
  });

  it('permits workers to manage only rotas for groups they belong to', async () => {
    await expect(
      setup('open', true).service.requireRosterManager('g1', worker),
    ).resolves.toBeUndefined();
    await expect(
      setup('open').service.requireRosterManager('g1', worker),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup('open', true).service.requireRosterManager('g1', member),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup('open', true).service.requireManager('g1', worker),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
