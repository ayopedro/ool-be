import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { ChildrenService } from './children.service';
import { sealBirthDate } from '../personal-data/birth-date';

const record = (guardians: string[]) => ({
  id: 'child',
  firstName: 'Tolu',
  lastName: 'Ade',
  ...sealBirthDate(new Date('2019-12-20T00:00:00Z')),
  birthdayShared: false,
  guardians: guardians.map((id) => ({
    member: { id, firstName: id, lastName: 'Ade' },
  })),
});

function setup(guardians = ['parent']) {
  const tx = {
    childGuardian: { delete: vi.fn() },
    child: { delete: vi.fn() },
  };
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue({ id: 'parent' }),
      findFirst: vi.fn().mockResolvedValue({ id: 'other' }),
    },
    child: {
      findFirst: vi
        .fn()
        .mockImplementation(({ where }) =>
          guardians.includes(where.guardians.some.memberId)
            ? Promise.resolve(record(guardians))
            : Promise.resolve(null),
        ),
      findMany: vi.fn().mockResolvedValue([record(guardians)]),
      create: vi.fn().mockResolvedValue(record(['parent'])),
      update: vi.fn(),
      findUnique: vi.fn().mockResolvedValue({ member: null }),
    },
    childGuardian: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
    },
    $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const service = new ChildrenService(prisma as unknown as PrismaService);
  return { service, prisma, tx };
}

describe('ChildrenService', () => {
  it('adds a child with the parent as guardian, trimming names', async () => {
    const { service, prisma } = setup();
    await service.create('user', {
      firstName: ' Tolu ',
      lastName: 'Ade',
      dateOfBirth: '2019-12-20',
    });
    expect(prisma.child.create.mock.calls[0][0].data).toMatchObject({
      firstName: 'Tolu',
      birthdayShared: false,
      guardians: { create: [{ memberId: 'parent' }] },
    });
  });

  it('adds their spouse as the other parent when asked', async () => {
    const { service, prisma } = setup();
    prisma.member.findFirst.mockResolvedValue({ id: 'spouse' });
    await service.create('user', {
      firstName: 'Tolu',
      lastName: 'Ade',
      dateOfBirth: '2019-12-20',
      withSpouse: true,
    });
    expect(prisma.member.findFirst.mock.calls[0][0].where).toMatchObject({
      spouseId: 'parent',
    });
    expect(prisma.child.create.mock.calls[0][0].data.guardians).toEqual({
      create: [{ memberId: 'parent' }, { memberId: 'spouse' }],
    });
  });

  it('refuses a child 18 or over', async () => {
    const { service } = setup();
    await expect(
      service.create('user', {
        firstName: 'Big',
        lastName: 'Ade',
        dateOfBirth: '2000-01-01',
      }),
    ).rejects.toThrow(/until they turn 18/);
  });

  it('only lets guardians change a child', async () => {
    const { service, prisma } = setup(['someone-else']);
    await expect(
      service.update('user', 'child', { firstName: 'X' }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.child.update).not.toHaveBeenCalled();
  });

  it('keeps the child for the other parent when one removes them', async () => {
    const { service, tx } = setup(['parent', 'other']);
    await service.remove('user', 'child');
    expect(tx.childGuardian.delete).toHaveBeenCalled();
    expect(tx.child.delete).not.toHaveBeenCalled();
  });

  it('deletes the child when their last guardian removes them', async () => {
    const { service, tx } = setup(['parent']);
    await service.remove('user', 'child');
    expect(tx.child.delete).toHaveBeenCalledWith({ where: { id: 'child' } });
  });

  it('adds the other parent as a guardian once', async () => {
    const { service, prisma } = setup(['parent']);
    await service.addGuardian('user', 'child', { memberId: 'other' });
    expect(prisma.childGuardian.create).toHaveBeenCalledWith({
      data: { childId: 'child', memberId: 'other' },
    });
    await expect(
      service.addGuardian('user', 'child', { memberId: 'parent' }),
    ).rejects.toThrow(/already/);
  });

  it('lets a guardian share a child’s birthday', async () => {
    const { service, prisma } = setup(['parent']);
    prisma.child.update.mockResolvedValue({
      ...record(['parent']),
      birthdayShared: true,
    });
    const child = await service.update('user', 'child', {
      birthdayShared: true,
    });
    expect(prisma.child.update.mock.calls[0][0].data).toMatchObject({
      birthdayShared: true,
    });
    expect(child.birthdayShared).toBe(true);
  });

  it('refuses to change a child who has their own account', async () => {
    const { service, prisma } = setup(['parent']);
    prisma.child.findUnique.mockResolvedValue({
      member: { firstName: 'Tolu' },
    });
    await expect(
      service.update('user', 'child', { firstName: 'T' }),
    ).rejects.toThrow('Tolu has their own account now');
    expect(prisma.child.update).not.toHaveBeenCalled();
  });

  it('lists the parents of a member who was added as a child', async () => {
    const { service, prisma } = setup(['parent']);
    prisma.child.findUnique.mockResolvedValue({
      guardians: [
        {
          member: {
            id: 'p1',
            firstName: 'Ada',
            lastName: 'Ade',
            photoUrl: null,
          },
        },
      ],
    });
    await expect(service.parents('user')).resolves.toEqual([
      {
        memberId: 'p1',
        firstName: 'Ada',
        lastName: 'Ade',
        name: 'Ada Ade',
        photoUrl: null,
      },
    ]);
    prisma.child.findUnique.mockResolvedValue(null);
    await expect(service.parents('user')).resolves.toEqual([]);
  });

  it('lists only shared birthdays as celebrations', async () => {
    const { service, prisma } = setup(['parent']);
    prisma.child.findMany.mockResolvedValue([]);
    await service.celebrations(
      'user',
      { days: 14 },
      new Date('2026-12-15T10:00:00Z'),
    );
    expect(prisma.child.findMany.mock.calls[0][0].where).toMatchObject({
      birthdayShared: true,
    });
  });
});
