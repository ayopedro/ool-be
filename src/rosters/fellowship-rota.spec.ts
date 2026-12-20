import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { RostersService, weekdays } from './rosters.service';

const ada = { id: 'm1', firstName: 'Ada', lastName: 'Bello', userId: 'u1' };
const tobi = { id: 'm2', firstName: 'Tobi', lastName: 'Adeyemi', userId: 'u2' };
const leader = { id: 'm3', firstName: 'Kemi', lastName: 'Ola', userId: 'u3' };
const team = { kind: 'fellowship' as const, id: 'f1' };

function setup() {
  const upsert = vi.fn().mockResolvedValue({});
  const createMany = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    fellowship: {
      findUnique: vi.fn().mockResolvedValue({
        name: 'Peckham',
        meetingDayOfWeek: 3,
        leader,
        memberships: [{ member: ada }, { member: tobi }],
      }),
    },
    roster: {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      upsert,
    },
    member: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'm1', userId: 'u1' },
        { id: 'm3', userId: 'u3' },
      ]),
    },
    user: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((operations: unknown[]) => Promise.all(operations)),
    notification: { createMany, deleteMany: vi.fn() },
  };
  return {
    rosters: new RostersService(prisma as unknown as PrismaService),
    prisma,
    upsert,
    createMany,
  };
}

describe('House fellowship hosting rotas', () => {
  it('lists a weekday’s dates in a month', () => {
    expect(weekdays('2027-01', 3)).toEqual([
      '2027-01-06',
      '2027-01-13',
      '2027-01-20',
      '2027-01-27',
    ]);
  });

  it('suggests a host on each meeting day for a new rota', async () => {
    const { rosters } = setup();
    const rota = await rosters.get(team, '2027-01');
    expect(rota).toMatchObject({
      exists: false,
      roles: ['Host'],
      dates: ['2027-01-06', '2027-01-13', '2027-01-20', '2027-01-27'],
    });
  });

  it('takes members and the leader as hosts, and links notices to the fellowship', async () => {
    const { rosters, upsert, createMany } = setup();
    const save = (memberId: string) =>
      rosters.save(
        team,
        '2027-01',
        {
          roles: ['Host'],
          dates: ['2027-01-06'],
          assignments: [{ date: '2027-01-06', role: 'Host', memberId }],
          notify: true,
        },
        'u3',
      );
    await expect(save('m9')).rejects.toBeInstanceOf(BadRequestException);
    await save('m3');
    expect(upsert.mock.calls[0][0]).toMatchObject({
      where: { fellowshipId_month: { fellowshipId: 'f1', month: '2027-01' } },
      create: { fellowshipId: 'f1' },
    });
    expect(createMany.mock.calls[0][0].data[0]).toMatchObject({
      userId: 'u3',
      targetKind: 'FELLOWSHIP',
      targetId: 'f1',
    });
  });

  it('reminds the host the evening before', async () => {
    const { rosters, prisma, createMany } = setup();
    prisma.roster.findMany.mockResolvedValue([
      {
        id: 'r1',
        assignments: [{ date: '2027-01-06', role: 'Host', memberId: 'm1' }],
        department: null,
        group: null,
        fellowship: { id: 'f1', name: 'Peckham', slug: 'peckham' },
      },
    ]);
    await rosters.sendDueReminders(new Date('2027-01-05T18:00:00Z'));
    expect(createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        userId: 'u1',
        title: 'You’re on the Peckham house fellowship rota tomorrow',
        body: 'Host on Wed 6 Jan',
        targetKind: 'FELLOWSHIP',
      }),
    ]);
  });
});
