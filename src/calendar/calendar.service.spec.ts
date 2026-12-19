import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { RostersService } from '../rosters/rosters.service';
import { CalendarService } from './calendar.service';
import { sealBirthDate } from '../personal-data/birth-date';

const event = (overrides: Record<string, unknown>) => ({
  id: 'e1',
  title: 'Sunday service',
  description: null,
  date: '2026-11-01',
  times: '9am & 11am',
  startsAt: new Date('2026-11-01T09:00:00Z'),
  startTimezone: 'Europe/London',
  location: 'Main hall',
  isCsr: false,
  departmentId: null,
  groupId: null,
  showOnWebsite: false,
  repeat: 'WEEKLY',
  repeatUntil: null,
  skipDates: [],
  durationMinutes: 105,
  department: null,
  group: null,
  replaces: null,
  replacements: [],
  ...overrides,
});

const fellowship = {
  id: 'f1',
  slug: 'shirley',
  name: 'Shirley fellowship',
  meetingDayOfWeek: 4,
  meetingStartTime: '19:30',
  timezone: 'Europe/London',
  meetingMode: 'HYBRID',
  venueName: null,
  area: 'Shirley',
};

function service(
  member: unknown = null,
  events: unknown[] = [],
  duties: unknown[] = [],
) {
  const prisma = {
    child: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'child',
          firstName: 'Tolu',
          lastName: 'Ade',
          ...sealBirthDate(new Date('2019-06-05T00:00:00Z')),
          guardians: [],
        },
      ]),
    },
    member: {
      findUnique: vi.fn().mockResolvedValue(member),
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'm2',
          firstName: 'Tobi',
          lastName: 'Adeyemi',
          ...sealBirthDate(new Date('1990-12-10T00:00:00Z')),
          weddingDate: null,
        },
      ]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    event: { findMany: vi.fn().mockResolvedValue(events) },
  };
  const rosters = {
    dutiesFor: vi.fn().mockResolvedValue(duties),
    teamDuties: vi.fn().mockResolvedValue([]),
  } as unknown as RostersService;
  return {
    calendar: new CalendarService(prisma as unknown as PrismaService, rosters),
    prisma,
    rosters,
  };
}

describe('CalendarService', () => {
  beforeEach(() => vi.stubEnv('FRONTEND_URL', 'https://church.example'));
  afterEach(() => vi.unstubAllEnvs());

  it('limits the range', async () => {
    const { calendar } = service();
    await expect(calendar.items('2026-12-10', '2026-12-01')).rejects.toThrow();
    await expect(calendar.items('2026-01-01', '2026-12-31')).rejects.toThrow(
      'at most 100 days',
    );
  });

  it('shows visitors repeating church events and nothing private', async () => {
    const { calendar, prisma } = service(null, [event({})]);
    const items = await calendar.items('2026-12-01', '2026-12-14');
    expect(prisma.member.findUnique).not.toHaveBeenCalled();
    expect(items.map((item) => [item.date, item.title, item.sortTime])).toEqual(
      [
        ['2026-12-06', 'Sunday service', '09:00'],
        ['2026-12-13', 'Sunday service', '09:00'],
      ],
    );
    expect(items[0]).toMatchObject({
      path: '/events/e1',
      repeats: true,
      private: false,
      mine: false,
    });
  });

  it('drops a regular event on dates a special event replaces it', async () => {
    const { calendar } = service(null, [
      event({ replacements: [{ date: '2026-12-06' }] }),
      event({
        id: 'e3',
        title: 'Thanksgiving service',
        date: '2026-12-06',
        repeat: null,
        replaces: { title: 'Sunday service' },
      }),
    ]);
    const items = await calendar.items('2026-12-01', '2026-12-14');
    expect(items.map((item) => [item.date, item.title, item.replaces])).toEqual(
      [
        ['2026-12-06', 'Thanksgiving service', 'Sunday service'],
        ['2026-12-13', 'Sunday service', null],
      ],
    );
  });

  it('adds a member’s department events, fellowship meetings and celebrations', async () => {
    const member = {
      id: 'm1',
      departments: [{ departmentId: 'd1' }],
      groups: [],
      fellowships: [{ fellowship }],
      ledFellowships: [],
    };
    const { calendar } = service(member, [
      event({
        id: 'e2',
        title: 'Choir rehearsal',
        date: '2026-12-05',
        repeat: null,
        departmentId: 'd1',
        department: { name: 'Choir', slug: 'choir' },
      }),
    ]);
    const items = await calendar.items('2026-12-01', '2026-12-14', 'user-1');
    expect(items.map((item) => [item.kind, item.date, item.title])).toEqual([
      ['fellowship', '2026-12-03', 'Shirley fellowship'],
      ['event', '2026-12-05', 'Choir rehearsal'],
      ['birthday', '2026-12-10', 'Tobi Adeyemi’s birthday'],
      ['fellowship', '2026-12-10', 'Shirley fellowship'],
    ]);
    const rehearsal = items.find((item) => item.kind === 'event');
    expect(rehearsal).toMatchObject({
      private: true,
      mine: true,
      path: '/portal/departments/choir',
      host: { kind: 'department', name: 'Choir' },
    });
    expect(items[0]).toMatchObject({
      time: '7:30pm',
      location: 'Shirley and online',
    });
  });

  it('puts a member’s rota duties on their calendar', async () => {
    const member = {
      id: 'm1',
      departments: [{ departmentId: 'd1' }],
      groups: [],
      fellowships: [],
      ledFellowships: [],
    };
    const { calendar } = service(
      member,
      [],
      [
        {
          date: '2026-12-06',
          role: 'Sound',
          memberId: 'm1',
          team: {
            kind: 'group',
            id: 'g1',
            name: 'Hospitality',
            slug: 'hospitality',
          },
        },
      ],
    );
    const items = await calendar.items('2026-12-01', '2026-12-07', 'user-1');
    expect(items[0]).toMatchObject({
      kind: 'duty',
      title: 'On the rota: Sound',
      mine: true,
      path: '/portal/groups/hospitality',
      host: { kind: 'group', name: 'Hospitality' },
    });
  });

  it('keeps formerly shared private-group events on the member calendar only', async () => {
    const member = {
      id: 'm1',
      departments: [],
      groups: [{ groupId: 'g1' }],
      fellowships: [],
      ledFellowships: [],
    };
    const { calendar, prisma } = service(member, [
      event({
        date: '2026-12-05',
        repeat: null,
        groupId: 'g1',
        showOnWebsite: true,
        group: {
          name: 'Private group',
          slug: 'private-group',
          isPrivate: true,
        },
      }),
    ]);
    const items = await calendar.items('2026-12-01', '2026-12-14', 'user-1');
    expect(items.find((item) => item.kind === 'event')).toMatchObject({
      private: true,
      mine: true,
      path: '/portal/groups/private-group',
    });
    expect(
      JSON.stringify(prisma.event.findMany.mock.calls[0][0].where),
    ).toContain('"isPrivate":false');
  });

  it('shows a team’s own calendar: all its events and everyone’s duties', async () => {
    const { calendar, prisma, rosters } = service(null, [
      event({
        id: 'e9',
        groupId: 'g1',
        showOnWebsite: false,
        group: { name: 'Hospitality', slug: 'hospitality' },
      }),
    ]);
    (rosters.teamDuties as ReturnType<typeof vi.fn>).mockResolvedValue([
      { date: '2026-12-06', role: 'Welcome', memberId: 'm1', name: 'Ada B.' },
    ]);
    const items = await calendar.teamItems(
      { kind: 'group', id: 'g1' },
      '2026-12-01',
      '2026-12-31',
    );
    expect(prisma.event.findMany.mock.calls[0][0].where.AND[0]).toEqual({
      groupId: 'g1',
    });
    expect(items.find((item) => item.kind === 'duty')).toMatchObject({
      title: 'Welcome: Ada B.',
      date: '2026-12-06',
    });
    expect(items.some((item) => item.kind === 'event' && item.mine)).toBe(true);
  });

  it('shows group events when rotas are disabled, without exposing old duties', async () => {
    const prisma = {
      group: {
        findFirst: vi.fn().mockResolvedValue({ allowRota: false }),
      },
      event: {
        findMany: vi.fn().mockResolvedValue([
          event({
            id: 'group-event',
            title: 'Group meeting',
            date: '2026-12-06',
            repeat: null,
            groupId: 'g1',
            group: { name: 'Hospitality', slug: 'hospitality' },
          }),
        ]),
      },
      roster: { findMany: vi.fn() },
    };
    const database = prisma as unknown as PrismaService;
    const calendar = new CalendarService(
      database,
      new RostersService(database),
    );

    const items = await calendar.teamItems(
      { kind: 'group', id: 'g1' },
      '2026-12-01',
      '2026-12-31',
    );
    expect(items).toEqual([
      expect.objectContaining({ kind: 'event', title: 'Group meeting' }),
    ]);
    expect(prisma.roster.findMany).not.toHaveBeenCalled();
  });

  it('builds a personal feed from the private token, without other people’s celebrations', async () => {
    const member = {
      id: 'm1',
      departments: [],
      groups: [],
      fellowships: [{ fellowship }],
      ledFellowships: [],
    };
    const { calendar, prisma } = service(member, [event({})]);
    const text = await calendar.personalFeed(
      'token-abcdefghijklmnopqrstuvwxyz',
    );
    expect(prisma.member.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { calendarToken: 'token-abcdefghijklmnopqrstuvwxyz' },
      }),
    );
    expect(text).toContain('SUMMARY:Sunday service');
    expect(text).toContain('SUMMARY:Shirley fellowship');
    expect(text).toContain('URL:https://church.example/events/e1');
    expect(text).not.toContain('birthday');
  });

  it('rejects unknown personal feed tokens', async () => {
    const { calendar } = service(null);
    await expect(
      calendar.personalFeed('nope-nope-nope-nope-nope'),
    ).rejects.toThrow('Calendar not found');
  });
});
