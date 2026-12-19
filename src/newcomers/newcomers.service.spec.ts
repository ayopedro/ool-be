import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { AccountInvitesService } from './account-invites.service';
import { NewcomersService } from './newcomers.service';

const details = {
  firstName: 'Thomas',
  lastName: 'Didymus',
  email: 'Thomas@Example.org',
  consent: true,
};

function setup(existing: unknown[] = [], department: unknown = null) {
  const create = vi.fn().mockResolvedValue({
    id: 'n1',
    firstName: 'Thomas',
    lastName: 'Didymus',
    email: 'thomas@example.org',
    phone: null,
  });
  const update = vi.fn().mockResolvedValue({
    id: 'n0',
    firstName: 'Thomas',
    lastName: 'Didymus',
    email: 'thomas@example.org',
    phone: '07700 900123',
  });
  const findMany = vi.fn().mockResolvedValue(existing);
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const createMany = vi.fn().mockResolvedValue({ count: 1 });
  const userFindMany = vi.fn().mockResolvedValue([{ id: 'team-1' }]);
  const prayerCreate = vi.fn().mockResolvedValue({});
  const departmentFindFirst = vi.fn().mockResolvedValue(department);
  const prisma = {
    department: { findFirst: departmentFindFirst },
    prayerRequest: { create: prayerCreate },
    newcomer: { create, update, findMany },
    notification: { createMany, deleteMany },
    user: { findMany: userFindMany },
  } as unknown as PrismaService;
  const inviteOrLink = vi
    .fn()
    .mockResolvedValue({ userId: 'user-1', status: 'invited' });
  const service = new NewcomersService(prisma, {
    inviteOrLink,
  } as unknown as AccountInvitesService);
  return {
    service,
    create,
    update,
    createMany,
    deleteMany,
    inviteOrLink,
    prayerCreate,
    userFindMany,
    departmentFindFirst,
  };
}

const member = (id: string, roles: string[] = []) =>
  ({
    id,
    isSuperAdmin: false,
    roles: roles.map((name) => ({ name, scopes: [] })),
    permissionProfiles: [],
  }) as never;

const earlier = {
  id: 'n0',
  firstName: 'Thomas',
  lastName: 'Didymus',
  email: null,
  phone: '+44 7700 900123',
  area: 'Shirley',
  heardFrom: null,
  interests: ['choir'],
  wantsVisit: false,
  userId: null,
  createdAt: new Date('2026-11-01T10:00:00Z'),
};

describe('NewcomersService', () => {
  it('updates the existing record when someone fills in the form again', async () => {
    const { service, create, update, createMany, deleteMany } = setup([
      earlier,
    ]);
    await expect(
      service.submit({
        ...details,
        phone: '07700 900123',
        interests: ['media'],
        message: 'Back again!',
      }),
    ).resolves.toEqual({ status: 'received', account: null });
    expect(create).not.toHaveBeenCalled();
    const data = update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      email: 'thomas@example.org',
      area: 'Shirley',
      interests: ['choir', 'media'],
    });
    expect(data.notes.create.body).toContain('Message: Back again!');
    expect(deleteMany).toHaveBeenCalled();
    expect(createMany.mock.calls[0][0].data[0].body).toContain('again');
  });

  it('tells the team when the person is already on the list', async () => {
    const { service, create } = setup([
      { ...earlier, email: 'thomas@example.org' },
    ]);
    await expect(
      service.add(details, { id: 'u1' } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });

  it('stores the form, lower-cases the email and tells the follow-up team', async () => {
    const { service, create, createMany, inviteOrLink } = setup();
    await expect(service.submit(details)).resolves.toEqual({
      status: 'received',
      account: null,
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      email: 'thomas@example.org',
      source: 'website',
      consentedAt: expect.any(Date),
    });
    expect(createMany.mock.calls[0][0].data[0]).toMatchObject({
      userId: 'team-1',
      type: 'NEWCOMER',
      targetId: 'n1',
    });
    expect(inviteOrLink).not.toHaveBeenCalled();
  });

  it('records whether the team says they agreed to the privacy notice', async () => {
    const { service, create } = setup();
    const team = { id: 'team-1' } as never;
    await service.add({ ...details, consent: undefined }, team).catch(() => {});
    await service.add({ ...details, consent: true }, team).catch(() => {});
    expect(create.mock.calls[0][0].data.consentedAt).toBeNull();
    expect(create.mock.calls[1][0].data.consentedAt).toEqual(expect.any(Date));
  });

  it('creates an account and invites them when asked', async () => {
    const { service, update, inviteOrLink } = setup();
    const result = await service.submit({ ...details, createAccount: true });
    expect(inviteOrLink).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'thomas@example.org',
        firstName: 'Thomas',
      }),
    );
    expect(update.mock.calls[0][0].data).toMatchObject({ userId: 'user-1' });
    expect(result.account).toBe('invited');
  });

  it('needs consent, a way to get in touch, and an email for an account', async () => {
    const { service } = setup();
    await expect(
      service.submit({ ...details, consent: false }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.submit({ ...details, email: null }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.submit({
        ...details,
        email: null,
        phone: '07700 900123',
        createAccount: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('quietly drops bot submissions', async () => {
    const { service, create } = setup();
    await service.submit({ ...details, website: 'spam' });
    expect(create).not.toHaveBeenCalled();
  });

  it('passes prayer requests to the intercessors', async () => {
    const { service, prayerCreate } = setup();
    await service.submit({ ...details, prayerRequest: 'Pray for my family' });
    expect(prayerCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        message: 'Pray for my family',
        name: 'Thomas Didymus',
        isAnonymous: false,
      }),
    });
  });

  it('summarises arrivals, progress and interests', async () => {
    const now = new Date('2026-11-30T12:00:00Z');
    const prisma = {
      newcomer: {
        groupBy: vi
          .fn()
          .mockResolvedValueOnce([
            { status: 'NEW', _count: { _all: 1 } },
            { status: 'JOINED', _count: { _all: 1 } },
          ])
          .mockResolvedValueOnce([
            { heardFrom: 'Social media', _count: { _all: 2 } },
          ]),
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            {
              createdAt: new Date('2026-11-02'),
              status: 'JOINED',
              source: 'website',
            },
            {
              createdAt: new Date('2026-10-05'),
              status: 'NEW',
              source: 'team',
            },
          ])
          .mockResolvedValueOnce([
            { interests: ['baptism', 'prayer'] },
            { interests: ['baptism'] },
          ]),
        count: vi.fn().mockResolvedValue(1),
      },
    } as unknown as PrismaService;
    const insights = await new NewcomersService(
      prisma,
      {} as AccountInvitesService,
    ).insights(now);
    expect(insights.total).toBe(2);
    expect(insights.joinedRate).toBe(0.5);
    expect(insights.months.at(-1)).toEqual({
      month: '2026-11',
      arrived: 1,
      joined: 1,
    });
    expect(insights.months.at(-2)).toEqual({
      month: '2026-10',
      arrived: 1,
      joined: 0,
    });
    expect(insights.interests[0]).toEqual({ interest: 'baptism', count: 2 });
  });

  it('lets the Follow-Up department follow up new members', async () => {
    const { service, departmentFindFirst } = setup([], {
      leaderUserId: 'leader-1',
      leader: null,
      memberships: [{ memberId: 'm1' }],
    });
    await expect(service.access(member('u1'))).resolves.toEqual({
      canView: true,
    });
    expect(departmentFindFirst.mock.calls[0][0].where).toEqual({
      slug: 'follow-up',
      archived: false,
    });
  });

  it('keeps everyone else out', async () => {
    const { service } = setup([], {
      leaderUserId: 'leader-1',
      leader: null,
      memberships: [],
    });
    await expect(service.requireAccess(member('u1'))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.access(member('leader-1'))).resolves.toEqual({
      canView: true,
    });
  });

  it('tells the Follow-Up department about new members too', async () => {
    const { service, userFindMany } = setup();
    await service.submit(details);
    const where = JSON.stringify(userFindMany.mock.calls[0][0].where);
    expect(where).toContain('"slug":"follow-up"');
    expect(where).toContain('newcomers:manage');
  });
});
