import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { RostersService, sundays } from './rosters.service';

const ada = { id: 'm1', firstName: 'Ada', lastName: 'Bello', userId: 'u1' };
const tobi = { id: 'm2', firstName: 'Tobi', lastName: 'Adeyemi', userId: 'u2' };

function setup(saved: unknown = null) {
  const upsert = vi.fn().mockResolvedValue({});
  const createMany = vi.fn().mockResolvedValue({ count: 2 });
  const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
  const prisma = {
    department: {
      findFirst: vi.fn().mockResolvedValue({
        name: 'Media',
        memberships: [{ member: ada }, { member: tobi }],
      }),
    },
    departmentRoster: {
      findUnique: vi.fn().mockResolvedValue(saved),
      findFirst: vi.fn().mockResolvedValue({ roles: ['Sound', 'Camera'] }),
      upsert,
      deleteMany,
    },
    user: { findMany: vi.fn().mockResolvedValue([]) },
    notification: { createMany, deleteMany },
  };
  return {
    rosters: new RostersService(prisma as unknown as PrismaService),
    upsert,
    createMany,
  };
}

const rota = {
  roles: ['Sound', 'Camera'],
  dates: ['2026-12-13', '2026-12-06'],
  assignments: [
    { date: '2026-12-06', role: 'Sound', memberId: 'm1' },
    { date: '2026-12-13', role: 'Sound', memberId: 'm1' },
    { date: '2026-12-06', role: 'Camera', memberId: 'm2' },
  ],
};

describe('RostersService', () => {
  it('lists the Sundays in a month', () => {
    expect(sundays('2026-12')).toEqual([
      '2026-12-06',
      '2026-12-13',
      '2026-12-20',
      '2026-12-27',
    ]);
  });

  it('suggests last month’s roles and this month’s Sundays for a new rota', async () => {
    const { rosters } = setup();
    await expect(rosters.get('d1', '2027-01')).resolves.toMatchObject({
      exists: false,
      roles: ['Sound', 'Camera'],
      dates: [
        '2027-01-03',
        '2027-01-10',
        '2027-01-17',
        '2027-01-24',
        '2027-01-31',
      ],
    });
  });

  it('saves a rota and tells each person their duties', async () => {
    const { rosters, upsert, createMany } = setup();
    await rosters.save('d1', '2026-12', { ...rota, notify: true }, 'u9');
    expect(upsert.mock.calls[0][0].create).toMatchObject({
      month: '2026-12',
      dates: ['2026-12-06', '2026-12-13'],
    });
    const notices = createMany.mock.calls[0][0].data;
    expect(notices).toHaveLength(2);
    expect(notices[0]).toMatchObject({
      userId: 'u1',
      type: 'ROSTER',
      title: 'Your Media rota for December',
      body: 'Sound on Sun 6 Dec, Sound on Sun 13 Dec',
      targetKind: 'DEPARTMENT',
    });
  });

  it('only takes department members, the rota’s dates and roles, and one person per role', async () => {
    const { rosters } = setup();
    const bad = [
      { ...rota, dates: ['2027-01-03'] },
      {
        ...rota,
        assignments: [{ date: '2026-12-06', role: 'Lights', memberId: 'm1' }],
      },
      {
        ...rota,
        assignments: [
          { date: '2026-12-06', role: 'Sound', memberId: 'stranger' },
        ],
      },
      {
        ...rota,
        assignments: [
          { date: '2026-12-06', role: 'Sound', memberId: 'm1' },
          { date: '2026-12-06', role: 'Sound', memberId: 'm2' },
        ],
      },
    ];
    for (const dto of bad)
      await expect(
        rosters.save('d1', '2026-12', dto, 'u9'),
      ).rejects.toBeInstanceOf(BadRequestException);
    await expect(rosters.get('d1', 'December')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
