import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { ukNow } from '../common/uk-time';
import { RostersService, sundays } from './rosters.service';

const media = { kind: 'department' as const, id: 'd1' };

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
    group: {
      findFirst: vi.fn().mockResolvedValue({
        name: 'Hospitality',
        allowRota: true,
        members: [{ member: ada }],
      }),
    },
    roster: {
      findUnique: vi.fn().mockResolvedValue(saved),
      findFirst: vi.fn().mockResolvedValue({ roles: ['Sound', 'Camera'] }),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      upsert,
      deleteMany,
    },
    member: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'm1', userId: 'u1' },
        { id: 'm2', userId: 'u2' },
      ]),
    },
    user: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((operations: unknown[]) => Promise.all(operations)),
    notification: { createMany, deleteMany },
  };
  return {
    rosters: new RostersService(prisma as unknown as PrismaService),
    upsert,
    createMany,
    prisma,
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
    await expect(rosters.get(media, '2027-01')).resolves.toMatchObject({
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
    await rosters.save(media, '2026-12', { ...rota, notify: true }, 'u9');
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

  it('plans several months at once, one rota per month', async () => {
    const { rosters, upsert, createMany, prisma } = setup();
    prisma.roster.findMany.mockResolvedValueOnce([
      {
        month: '2027-02',
        roles: ['Sound', 'Lights'],
        dates: ['2027-02-07'],
        notes: 'Arrive early',
        assignments: [{ date: '2027-02-07', role: 'Sound', memberId: 'm2' }],
        updatedAt: new Date('2027-01-20'),
      },
    ]);
    await expect(rosters.get(media, '2027-01..2027-03')).resolves.toMatchObject(
      {
        month: '2027-01..2027-03',
        exists: true,
        months: [
          { month: '2027-01', exists: false },
          { month: '2027-02', exists: true },
          { month: '2027-03', exists: false },
        ],
        roles: ['Sound', 'Lights'],
        notes: 'Arrive early',
        assignments: [{ date: '2027-02-07', name: 'Tobi Adeyemi' }],
      },
    );
    const span = await rosters.get(media, '2027-01..2027-03');
    expect(span.dates).toContain('2027-01-03');
    expect(span.dates).toContain('2027-02-07');
    expect(span.dates).toContain('2027-03-28');

    upsert.mockClear();
    await rosters.save(
      media,
      '2027-01..2027-03',
      {
        roles: ['Sound'],
        dates: ['2027-03-07', '2027-01-03'],
        assignments: [
          { date: '2027-01-03', role: 'Sound', memberId: 'm1' },
          { date: '2027-03-07', role: 'Sound', memberId: 'm1' },
        ],
        notify: true,
      },
      'u9',
    );
    expect(upsert.mock.calls.map(([call]) => call.create)).toMatchObject([
      { month: '2027-01', dates: ['2027-01-03'] },
      { month: '2027-03', dates: ['2027-03-07'] },
    ]);
    // February was left with no dates, so its rota goes.
    expect(prisma.roster.deleteMany).toHaveBeenCalledWith({
      where: { departmentId: 'd1', month: { in: ['2027-02'] } },
    });
    expect(createMany.mock.calls[0][0].data[0]).toMatchObject({
      title: 'Your Media rota for January to March',
      body: 'Sound on Sun 3 Jan, Sound on Sun 7 Mar',
    });
  });

  it('plans up to six months, with dates inside them', async () => {
    const { rosters } = setup();
    for (const span of [
      '2027-01..2027-07',
      '2027-03..2027-01',
      '2027-1',
      '2027-01..',
    ])
      await expect(rosters.get(media, span)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    await expect(rosters.get(media, '2026-11..2027-04')).resolves.toBeTruthy();
    await expect(
      rosters.save(
        media,
        '2027-01..2027-02',
        { roles: ['Sound'], dates: ['2027-03-07'], assignments: [] },
        'u9',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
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
        rosters.save(media, '2026-12', dto, 'u9'),
      ).rejects.toBeInstanceOf(BadRequestException);
    await expect(rosters.get(media, 'December')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses rotas for groups that have not enabled them', async () => {
    const { rosters, prisma } = setup();
    prisma.group.findFirst.mockResolvedValue({
      name: 'Hospitality',
      allowRota: false,
      members: [],
    });
    await expect(
      rosters.get({ kind: 'group', id: 'g1' }, '2026-12'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('includes duties on enabled group and department calendars', async () => {
    const { rosters, prisma } = setup();
    prisma.roster.findMany.mockResolvedValue([
      { assignments: rota.assignments },
    ]);
    for (const team of [media, { kind: 'group' as const, id: 'g1' }]) {
      await expect(
        rosters.teamDuties(team, '2026-12-06', '2026-12-06'),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: 'Sound', name: 'Ada B.' }),
        ]),
      );
    }
  });

  it('keeps a group’s rota to its members and links notices to the group', async () => {
    const { rosters, upsert, createMany } = setup();
    const group = { kind: 'group' as const, id: 'g1' };
    await expect(
      rosters.save(group, '2026-12', { ...rota, notify: true }, 'u9'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await rosters.save(
      group,
      '2026-12',
      {
        roles: ['Welcome'],
        dates: ['2026-12-06'],
        assignments: [{ date: '2026-12-06', role: 'Welcome', memberId: 'm1' }],
        notify: true,
      },
      'u9',
    );
    expect(upsert.mock.calls[0][0]).toMatchObject({
      where: { groupId_month: { groupId: 'g1', month: '2026-12' } },
      create: { groupId: 'g1' },
    });
    expect(createMany.mock.calls[0][0].data[0]).toMatchObject({
      title: 'Your Hospitality rota for December',
      targetKind: 'GROUP',
      targetId: 'g1',
    });
  });

  it('reads the UK date and hour, including across the clocks changing', () => {
    expect(ukNow(new Date('2026-12-05T17:30:00Z'))).toEqual({
      date: '2026-12-05',
      hour: 17,
    });
    expect(ukNow(new Date('2026-07-04T23:30:00Z'))).toEqual({
      date: '2026-07-05',
      hour: 0,
    });
  });

  it('reminds people the evening before their duty, once', async () => {
    const { rosters, prisma, createMany } = setup();
    prisma.roster.findMany.mockResolvedValue([
      {
        id: 'r1',
        assignments: rota.assignments,
        department: { id: 'd1', name: 'Media', slug: 'media' },
        group: null,
      },
    ]);
    await rosters.sendDueReminders(new Date('2026-12-05T12:00:00Z'));
    expect(prisma.roster.findMany).not.toHaveBeenCalled();

    await rosters.sendDueReminders(new Date('2026-12-05T18:00:00Z'));
    expect(prisma.roster.findMany.mock.calls[0][0].where).toMatchObject({
      month: '2026-12',
      dates: { has: '2026-12-06' },
    });
    expect(prisma.roster.updateMany.mock.calls[0][0]).toMatchObject({
      data: { remindedDates: { push: '2026-12-06' } },
    });
    const notices = createMany.mock.calls[0][0].data;
    expect(notices).toEqual([
      expect.objectContaining({
        userId: 'u1',
        title: 'You’re on the Media rota tomorrow',
        body: 'Sound on Sun 6 Dec',
      }),
      expect.objectContaining({ userId: 'u2', body: 'Camera on Sun 6 Dec' }),
    ]);

    createMany.mockClear();
    prisma.roster.updateMany.mockResolvedValue({ count: 0 });
    await rosters.sendDueReminders(new Date('2026-12-05T18:30:00Z'));
    expect(createMany).not.toHaveBeenCalled();
  });
});
