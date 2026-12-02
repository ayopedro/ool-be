import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import { GroupsService } from './groups.service';

const user = {
  id: 'u1',
  roles: [{ name: 'member', scopes: [] }],
} as unknown as AuthenticatedUser;

function setup(groupGender: 'MALE' | 'FEMALE' | null, memberGender: string) {
  const tx = {
    group: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ access: 'open', gender: groupGender }),
    },
    member: {
      findUnique: vi.fn().mockResolvedValue({ id: 'm1', gender: memberGender }),
    },
    groupMember: {
      findUnique: vi.fn().mockResolvedValue(null),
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

describe('men-only and women-only groups', () => {
  it('lets in only members of that gender, and asks others without one to set it', async () => {
    await expect(
      setup('FEMALE', 'FEMALE').service.join('g1', user),
    ).resolves.toEqual({ status: 'member' });

    const men = setup('FEMALE', 'MALE');
    await expect(men.service.join('g1', user)).rejects.toThrow(
      'This group is for women.',
    );
    expect(men.tx.groupMember.create).not.toHaveBeenCalled();

    await expect(
      setup('MALE', 'UNSPECIFIED').service.join('g1', user),
    ).rejects.toThrow(
      new ForbiddenException(
        'This group is for men. Add your gender to your profile to join.',
      ),
    );
  });

  it('leaves groups for everyone open to everyone', async () => {
    await expect(
      setup(null, 'UNSPECIFIED').service.join('g1', user),
    ).resolves.toEqual({ status: 'member' });
  });
});
