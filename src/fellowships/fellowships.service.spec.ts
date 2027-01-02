import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { FellowshipsService } from './fellowships.service';

const author = {
  id: 'member',
  userId: 'user',
  firstName: 'Test',
  lastName: 'Author',
};
const tie = new Date('2026-02-02T00:00:00Z');
const post = (id: string, createdAt: Date, parentId: string | null = null) => ({
  id,
  createdAt,
  parentId,
  content: id,
  author,
});

describe('FellowshipsService wall pagination', () => {
  const findMany = vi.fn();
  const findFirst = vi.fn();
  const reactionsGroupBy = vi.fn();
  const reactionsFindMany = vi.fn();
  const prisma = {
    fellowship: { findUnique: vi.fn().mockResolvedValue({ id: 'fellowship' }) },
    fellowshipPost: { findMany, findFirst },
    feedReaction: { groupBy: reactionsGroupBy, findMany: reactionsFindMany },
  } as unknown as PrismaService;
  const service = new FellowshipsService(prisma, {} as NotificationsService);

  beforeEach(() => {
    findMany.mockReset();
    findFirst.mockReset();
    reactionsGroupBy.mockReset().mockResolvedValue([]);
    reactionsFindMany.mockReset().mockResolvedValue([]);
  });

  it('shows reaction counts and the viewer’s own reaction on top-level posts', async () => {
    findMany
      .mockResolvedValueOnce([post('e', new Date('2026-02-03T00:00:00Z'))])
      .mockResolvedValueOnce([]);
    reactionsGroupBy.mockResolvedValue([
      { fellowshipPostId: 'e', reaction: 'PRAY', _count: { _all: 3 } },
      { fellowshipPostId: 'e', reaction: 'LIKE', _count: { _all: 1 } },
    ]);
    reactionsFindMany.mockResolvedValue([
      { fellowshipPostId: 'e', reaction: 'PRAY' },
    ]);

    const wall = await service.posts('fellowship', undefined, 5, 'viewer');

    expect(wall.items[0]).toMatchObject({
      reactionCounts: { LIKE: 1, LOVE: 0, PRAY: 3, CELEBRATE: 0, LAUGH: 0 },
      myReaction: 'PRAY',
    });
    expect(reactionsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          fellowshipPostId: { in: ['e'] },
          member: { userId: 'viewer' },
        },
      }),
    );
  });

  it('uses descending creation time and id cursors for all root pages', async () => {
    const newest = post('e', new Date('2026-02-03T00:00:00Z'));
    const tied = ['d', 'c', 'b'].map((id) => post(id, tie));
    const oldest = post('a', new Date('2026-02-01T00:00:00Z'));
    findMany
      .mockResolvedValueOnce([newest, tied[0], tied[1]])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([tied[1], tied[2], oldest])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([oldest])
      .mockResolvedValueOnce([]);

    const first = await service.posts('fellowship', undefined, 2);
    const second = await service.posts('fellowship', first.nextCursor!, 2);
    const third = await service.posts('fellowship', second.nextCursor!, 2);

    expect(
      [...first.items, ...second.items, ...third.items].map((p) => p.id),
    ).toEqual(['e', 'd', 'c', 'b', 'a']);
    expect(third.nextCursor).toBeNull();
    expect(findMany.mock.calls[0][0]).toMatchObject({
      where: { fellowshipId: 'fellowship', parentId: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 3,
    });
    expect(findMany.mock.calls[3][0]).toMatchObject({
      where: {
        fellowshipId: 'fellowship',
        parentId: null,
        OR: [{ createdAt: { lt: tie } }, { createdAt: tie, id: { lt: 'd' } }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    expect(findMany.mock.calls[6][0].where.OR).toEqual([
      { createdAt: { lt: tie } },
      { createdAt: tie, id: { lt: 'b' } },
    ]);
  });

  it('keeps reply preview and pagination chronological', async () => {
    const root = post('root', new Date('2026-02-03T00:00:00Z'));
    const replies = [
      post('a', tie, root.id),
      post('b', tie, root.id),
      post('c', new Date('2026-02-03T00:00:00Z'), root.id),
    ];
    findFirst.mockResolvedValue({ id: root.id });
    findMany
      .mockResolvedValueOnce([root])
      .mockResolvedValueOnce(replies)
      .mockResolvedValueOnce(replies.slice(0, 2))
      .mockResolvedValueOnce(replies.slice(1, 3))
      .mockResolvedValueOnce(replies.slice(2));

    const wall = await service.posts('fellowship', undefined, 1);
    expect(wall.items[0].replies.map((reply) => reply.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    const first = await service.replies('fellowship', root.id, undefined, 1);
    const second = await service.replies(
      'fellowship',
      root.id,
      first.nextCursor!,
      1,
    );
    const third = await service.replies(
      'fellowship',
      root.id,
      second.nextCursor!,
      1,
    );
    expect(
      [...first.items, ...second.items, ...third.items].map((p) => p.id),
    ).toEqual(['a', 'b', 'c']);
    expect(third.nextCursor).toBeNull();
    expect(findMany.mock.calls[1][0]).toMatchObject({
      where: { fellowshipId: 'fellowship', parentId: root.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(findMany.mock.calls[3][0]).toMatchObject({
      where: {
        fellowshipId: 'fellowship',
        parentId: root.id,
        OR: [{ createdAt: { gt: tie } }, { createdAt: tie, id: { gt: 'a' } }],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  });
});

describe('FellowshipsService moderation', () => {
  const postFindFirst = vi.fn();
  const postDeleteMany = vi.fn();
  const fellowshipFindUnique = vi.fn();
  const memberFindUnique = vi.fn();
  const requestDeleteMany = vi.fn();
  const prisma = {
    fellowship: { findUnique: fellowshipFindUnique },
    member: { findUnique: memberFindUnique },
    fellowshipPost: { findFirst: postFindFirst, deleteMany: postDeleteMany },
    fellowshipMembershipRequest: { deleteMany: requestDeleteMany },
    fellowshipMembership: { findFirst: vi.fn().mockResolvedValue(null) },
  } as unknown as PrismaService;
  const membership = vi.fn();
  const service = new FellowshipsService(prisma, {
    membership,
  } as unknown as NotificationsService);
  const wallPost = {
    author: { userId: 'author' },
    fellowship: { leader: { userId: 'leader' } },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    postFindFirst.mockResolvedValue(wallPost);
    postDeleteMany.mockResolvedValue({ count: 1 });
    fellowshipFindUnique.mockResolvedValue({ leaderMemberId: 'leader-member' });
    memberFindUnique.mockResolvedValue({ id: 'other-member' });
    requestDeleteMany.mockResolvedValue({ count: 1 });
  });

  it.each([
    ['the author', 'author', false],
    ['the leader', 'leader', false],
    ['a fellowship manager', 'admin', true],
  ])('lets %s delete a post', async (_who, userId, asManager) => {
    await service.deletePost('f', 'p', userId, asManager);
    expect(postDeleteMany).toHaveBeenCalledWith({
      where: { id: 'p', fellowshipId: 'f' },
    });
  });

  it('stops other members deleting a post', async () => {
    await expect(
      service.deletePost('f', 'p', 'someone'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(postDeleteMany).not.toHaveBeenCalled();
  });

  it('returns 404 for a post in another fellowship', async () => {
    postFindFirst.mockResolvedValue(null);
    await expect(service.deletePost('f', 'p', 'author')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lets a fellowship manager handle requests in place of the leader', async () => {
    await expect(service.reject('f', 'm', 'admin')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    fellowshipFindUnique.mockResolvedValue({ name: 'Portswood Fellowship' });
    memberFindUnique.mockResolvedValue({ userId: 'requester-user' });
    await service.reject('f', 'm', 'admin', true);
    expect(requestDeleteMany).toHaveBeenCalledWith({
      where: { fellowshipId: 'f', memberId: 'm' },
    });
    expect(membership).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'requester-user',
        kind: 'FELLOWSHIP',
        id: 'f',
        title: 'Membership request declined',
      }),
    );
  });
});

describe('FellowshipsService members and leader', () => {
  const fellowshipFindUnique = vi.fn();
  const fellowshipUpdate = vi.fn();
  const memberFindUnique = vi.fn();
  const membershipFindFirst = vi.fn();
  const membershipFindUnique = vi.fn();
  const membershipDeleteMany = vi.fn();
  const prisma = {
    fellowship: { findUnique: fellowshipFindUnique, update: fellowshipUpdate },
    member: { findUnique: memberFindUnique },
    fellowshipMembership: {
      findFirst: membershipFindFirst,
      findUnique: membershipFindUnique,
      deleteMany: membershipDeleteMany,
    },
  } as unknown as PrismaService;
  const service = new FellowshipsService(prisma, {} as NotificationsService);
  const person = (id: string, firstName: string) => ({
    id,
    firstName,
    lastName: 'Member',
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('lists members with the leader first, for a fellowship manager', async () => {
    fellowshipFindUnique
      .mockResolvedValueOnce({ leaderMemberId: 'lead' })
      .mockResolvedValueOnce({
        leader: person('lead', 'Zoe'),
        memberships: [
          { createdAt: tie, member: person('b', 'Bola'), permissions: [] },
          { createdAt: tie, member: person('lead', 'Zoe'), permissions: [] },
          { createdAt: tie, member: person('a', 'Ada'), permissions: [] },
        ],
      });
    const members = await service.members('f', 'admin', true);
    expect(members.map((m) => [m.id, m.isLeader])).toEqual([
      ['lead', true],
      ['a', false],
      ['b', false],
    ]);
  });

  it('includes a leader who has no membership row', async () => {
    fellowshipFindUnique
      .mockResolvedValueOnce({ leaderMemberId: 'lead' })
      .mockResolvedValueOnce({
        leader: person('lead', 'Zoe'),
        memberships: [
          { createdAt: tie, member: person('a', 'Ada'), permissions: [] },
        ],
      });
    const members = await service.members('f', 'admin', true);
    expect(members.map((m) => m.id)).toEqual(['lead', 'a']);
  });

  it('stops people outside the fellowship listing it', async () => {
    fellowshipFindUnique.mockResolvedValue({ leaderMemberId: 'lead' });
    memberFindUnique.mockResolvedValue({ id: 'someone' });
    membershipFindUnique.mockResolvedValue(null);
    await expect(service.members('f', 'user')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('shows its members the names but not what each was handed', async () => {
    fellowshipFindUnique
      .mockResolvedValueOnce({ leaderMemberId: 'lead' })
      .mockResolvedValueOnce({ leaderMemberId: 'lead' })
      .mockResolvedValueOnce({
        leader: person('lead', 'Zoe'),
        memberships: [
          { createdAt: tie, member: person('a', 'Ada'), permissions: ['ROTA'] },
        ],
      });
    memberFindUnique.mockResolvedValue({ id: 'a' });
    membershipFindUnique.mockResolvedValue({ memberId: 'a' });
    const members = await service.members('f', 'user');
    expect(members.map((m) => [m.id, m.permissions])).toEqual([
      ['lead', []],
      ['a', []],
    ]);
  });

  it('only lets an active member of the fellowship lead it', async () => {
    fellowshipFindUnique.mockResolvedValue({ leaderMemberId: null });
    membershipFindFirst.mockResolvedValue(null);
    await expect(
      service.setLeader('f', 'outsider', 'admin'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(membershipFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          fellowshipId: 'f',
          memberId: 'outsider',
        }),
      }),
    );
    expect(fellowshipUpdate).not.toHaveBeenCalled();
  });

  it('sets or clears the leader', async () => {
    fellowshipFindUnique.mockResolvedValue({ leaderMemberId: null });
    membershipFindFirst.mockResolvedValue({ memberId: 'a' });
    const get = vi.spyOn(service, 'get').mockResolvedValue({} as never);
    await service.setLeader('f', 'a', 'admin');
    expect(fellowshipUpdate).toHaveBeenCalledWith({
      where: { id: 'f' },
      data: { leaderMemberId: 'a' },
    });
    await service.setLeader('f', null, 'admin');
    expect(fellowshipUpdate).toHaveBeenLastCalledWith({
      where: { id: 'f' },
      data: { leaderMemberId: null },
    });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('will not remove the current leader', async () => {
    fellowshipFindUnique.mockResolvedValue({ leaderMemberId: 'lead' });
    await expect(
      service.removeMember('f', 'lead', 'admin', true),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(membershipDeleteMany).not.toHaveBeenCalled();
  });

  it('removes a member, or says they were not in it', async () => {
    fellowshipFindUnique.mockResolvedValue({ leaderMemberId: 'lead' });
    membershipDeleteMany.mockResolvedValueOnce({ count: 1 });
    await expect(
      service.removeMember('f', 'a', 'admin', true),
    ).resolves.toBeNull();
    expect(membershipDeleteMany).toHaveBeenCalledWith({
      where: { fellowshipId: 'f', memberId: 'a' },
    });
    membershipDeleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.removeMember('f', 'b', 'admin', true),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('FellowshipsService list', () => {
  const record = (id: string) => ({
    id,
    slug: id,
    name: id,
    description: '',
    area: 'North',
    meetingDayOfWeek: 3,
    meetingStartTime: '19:00',
    timezone: 'Europe/London',
    meetingMode: 'IN_PERSON',
    onlineMeetingUrl: null,
    venueName: null,
    leader: null,
    _count: { memberships: 4 },
  });
  const findMany = vi.fn();
  const groupBy = vi.fn();
  const prisma = {
    fellowship: { findMany },
    fellowshipMembershipRequest: { groupBy },
  } as unknown as PrismaService;
  const service = new FellowshipsService(prisma, {} as NotificationsService);

  beforeEach(() => {
    vi.resetAllMocks();
    findMany.mockResolvedValue([record('f1'), record('f2')]);
    groupBy.mockResolvedValue([{ fellowshipId: 'f1', _count: { _all: 2 } }]);
  });

  it('tells fellowship admins how many people are waiting to join each one', async () => {
    const { items } = await service.list({}, undefined, true);
    expect(items.map((item) => item.pendingRequests)).toEqual([2, 0]);
    expect(groupBy.mock.calls[0][0].where).toEqual({
      fellowshipId: { in: ['f1', 'f2'] },
    });
  });

  it('leaves the count out for everyone else', async () => {
    const { items } = await service.list({});
    expect(items[0]).not.toHaveProperty('pendingRequests');
    expect(groupBy).not.toHaveBeenCalled();
  });
});

describe('FellowshipsService meeting link and member count', () => {
  const record = (id: string) => ({
    id,
    slug: id,
    name: id,
    description: '',
    area: 'North',
    meetingDayOfWeek: 3,
    meetingStartTime: '19:00',
    timezone: 'Europe/London',
    meetingMode: 'ONLINE',
    onlineMeetingUrl: `https://meet.example.com/${id}`,
    venueName: null,
    leaderMemberId: id === 'led' ? 'me' : null,
    leader: null,
    _count: { memberships: 4 },
  });
  const prisma = {
    fellowship: {
      findMany: async () => ['led', 'joined', 'other'].map(record),
    },
    member: { findUnique: async () => ({ id: 'me' }) },
    fellowshipMembership: {
      findMany: async () => [{ fellowshipId: 'joined' }],
    },
    fellowshipMembershipRequest: {
      findMany: async () => [],
      groupBy: async () => [],
    },
  } as unknown as PrismaService;
  const service = new FellowshipsService(prisma, {} as NotificationsService);
  const byId = <T extends { id: string }>(items: T[]) =>
    Object.fromEntries(items.map((item) => [item.id, item])) as Record<
      string,
      T
    >;

  it('gives visitors neither', async () => {
    const { items } = await service.list({});
    for (const item of items)
      expect(item).toMatchObject({ onlineMeetingUrl: null, memberCount: null });
  });

  it('gives the link only to the fellowship’s own members and leader', async () => {
    const items = byId((await service.list({}, 'user-1')).items);
    expect(items.led.onlineMeetingUrl).toBe('https://meet.example.com/led');
    expect(items.joined.onlineMeetingUrl).toBe(
      'https://meet.example.com/joined',
    );
    expect(items.other.onlineMeetingUrl).toBeNull();
    expect(items.other.memberCount).toBe(4);
  });

  it('gives fellowship managers the link, so they can edit it', async () => {
    const items = byId((await service.list({}, 'user-1', true)).items);
    expect(items.other.onlineMeetingUrl).toBe('https://meet.example.com/other');
  });
});

describe('FellowshipsService joining more than one fellowship', () => {
  const requestDeleteMany = vi.fn();
  const requestUpsert = vi.fn();
  const tx = {
    fellowship: { findUnique: vi.fn() },
    member: { findUnique: vi.fn() },
    fellowshipMembership: { findUnique: vi.fn() },
    fellowshipMembershipRequest: {
      deleteMany: requestDeleteMany,
      upsert: requestUpsert,
    },
  };
  const prisma = {
    $transaction: (run: (client: typeof tx) => unknown) => run(tx),
  } as unknown as PrismaService;
  const service = new FellowshipsService(prisma, {} as NotificationsService);

  it('lets a member of one fellowship ask to join another, keeping their other requests', async () => {
    tx.fellowship.findUnique.mockResolvedValue({ leaderMemberId: 'leader' });
    tx.member.findUnique.mockResolvedValue({ id: 'member' });
    tx.fellowshipMembership.findUnique.mockResolvedValue(null);
    const notify = vi
      .spyOn(
        service as unknown as { notifyLeaderOfRequest: () => Promise<void> },
        'notifyLeaderOfRequest',
      )
      .mockResolvedValue(undefined);

    await expect(service.requestMembership('second', 'user')).resolves.toEqual({
      status: 'PENDING',
    });

    expect(requestUpsert).toHaveBeenCalledWith({
      where: {
        fellowshipId_memberId: { fellowshipId: 'second', memberId: 'member' },
      },
      create: { fellowshipId: 'second', memberId: 'member' },
      update: {},
    });
    expect(requestDeleteMany).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('second', 'member');
  });
});
