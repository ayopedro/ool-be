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
    member: {
      findUnique: vi.fn().mockResolvedValue({
        userId: 'u1',
        user: { roles: [{ name: 'member' }] },
      }),
    },
    user: { update: vi.fn().mockResolvedValue({}) },
  };
  return {
    tx,
    prisma,
    departments: new DepartmentsService(prisma as unknown as PrismaService),
  };
}

describe('department leaders', () => {
  it('makes one of its members the leader, with the leader’s permissions', async () => {
    const { departments, tx, prisma } = setup();
    await departments.update('d1', { leaderMemberId: 'm1' });
    // Only someone already in the department qualifies; nobody is added to it.
    expect(tx.member.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'm1',
      departments: { some: { departmentId: 'd1' } },
    });
    expect(tx.departmentMembership.createMany).not.toHaveBeenCalled();
    expect(tx.department.update.mock.calls[0][0].data).toMatchObject({
      leaderMemberId: 'm1',
      leaderUserId: 'u1',
      leaderName: 'Grace Eze',
    });
    // Leading is serving, so a plain member becomes a worker.
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { roles: { set: [{ name: 'worker' }] } },
    });
  });

  it('can leave a department without a leader', async () => {
    const { departments, tx, prisma } = setup();
    await departments.update('d1', { leaderMemberId: null });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(tx.department.update.mock.calls[0][0].data).toMatchObject({
      leaderMemberId: null,
      leaderUserId: null,
      leaderName: '',
    });
    expect(tx.departmentMembership.createMany).not.toHaveBeenCalled();
  });

  it('won’t make a non-member, inactive or unknown member the leader', async () => {
    const { departments } = setup(null);
    await expect(
      departments.update('d1', { leaderMemberId: 'm9' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a department without a leader, and refuses one up front', async () => {
    const { departments, tx } = setup();
    const details = {
      slug: 'media',
      name: 'Media',
      tagline: 'Sound and screens',
      description: 'We run the sound.',
    };
    await expect(
      departments.create({ ...details, leaderMemberId: 'm1' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.department.create).not.toHaveBeenCalled();
    await departments.create(details as never);
    expect(tx.department.create.mock.calls[0][0].data).toMatchObject({
      leaderUserId: null,
      leaderName: '',
    });
  });
});
