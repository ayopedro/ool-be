import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { DepartmentsService } from './departments.service';

const department = {
  id: 'd1',
  slug: 'media',
  name: 'Media',
  leaderName: '',
  leader: null,
};

function setup(
  member: unknown = {
    id: 'm1',
    userId: 'u1',
    firstName: 'Grace',
    lastName: 'Eze',
  },
) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ archived: false }]),
    member: {
      findFirst: vi.fn().mockResolvedValue(member),
      findMany: vi.fn().mockResolvedValue([]),
    },
    departmentMembership: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    departmentJoinRequest: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    department: {
      create: vi.fn().mockResolvedValue(department),
      update: vi.fn().mockResolvedValue(department),
    },
  };
  const prisma = {
    $transaction: vi.fn((work: (client: typeof tx) => unknown) => work(tx)),
  };
  return {
    tx,
    departments: new DepartmentsService(prisma as unknown as PrismaService),
  };
}

describe('department leaders', () => {
  it('makes any active member the leader, with the leader’s permissions', async () => {
    const { departments, tx } = setup();
    await departments.update('d1', { leaderMemberId: 'm1' });
    expect(tx.departmentMembership.createMany).toHaveBeenCalledWith({
      data: [{ departmentId: 'd1', memberId: 'm1' }],
      skipDuplicates: true,
    });
    expect(tx.department.update.mock.calls[0][0].data).toMatchObject({
      leaderMemberId: 'm1',
      leaderUserId: 'u1',
      leaderName: 'Grace Eze',
    });
  });

  it('can leave a department without a leader', async () => {
    const { departments, tx } = setup();
    await departments.update('d1', { leaderMemberId: null });
    expect(tx.department.update.mock.calls[0][0].data).toMatchObject({
      leaderMemberId: null,
      leaderUserId: null,
      leaderName: '',
    });
    expect(tx.departmentMembership.createMany).not.toHaveBeenCalled();
  });

  it('won’t make an inactive or unknown member the leader', async () => {
    const { departments } = setup(null);
    await expect(
      departments.update('d1', { leaderMemberId: 'm9' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('can name the leader when creating a department', async () => {
    const { departments, tx } = setup();
    await departments.create({
      slug: 'media',
      name: 'Media',
      tagline: 'Sound and screens',
      description: 'We run the sound.',
      leaderMemberId: 'm1',
    } as never);
    expect(tx.department.create.mock.calls[0][0].data).toMatchObject({
      leaderUserId: null,
    });
    expect(tx.department.update.mock.calls[0][0].data).toMatchObject({
      leaderMemberId: 'm1',
      leaderUserId: 'u1',
    });
  });
});
