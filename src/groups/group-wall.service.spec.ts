import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { GroupWallService } from './group-wall.service';

const member = {
  id: 'user-1',
  roles: [{ name: 'member', scopes: [] }],
} as unknown as AuthenticatedUser;

function service(group: unknown) {
  const prisma = {
    group: { findFirst: vi.fn().mockResolvedValue(group) },
    member: { findUnique: vi.fn().mockResolvedValue({ id: 'member-1' }) },
  } as unknown as PrismaService;
  return new GroupWallService(prisma, {} as NotificationsService);
}

describe('GroupWallService access', () => {
  it('lets group members see and post', async () => {
    const access = await service({
      id: 'g1',
      access: 'open',
      members: [{ memberId: 'member-1' }],
    }).access(member, 'youth');
    expect(access).toMatchObject({
      groupId: 'g1',
      canView: true,
      canPost: true,
      canModerate: false,
    });
  });

  it('keeps people outside the group out', async () => {
    const walls = service({ id: 'g1', access: 'closed', members: [] });
    await expect(walls.access(member, 'youth')).resolves.toMatchObject({
      canView: false,
      canPost: false,
    });
    await expect(walls.posts(member, 'youth')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      walls.createPost(member, 'youth', 'Hi'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps non-members out of an open group too', async () => {
    const walls = service({ id: 'g1', access: 'open', members: [] });
    await expect(walls.access(member, 'youth')).resolves.toMatchObject({
      canView: false,
      canPost: false,
      isMember: false,
      isOpen: true,
    });
    await expect(walls.posts(member, 'youth')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(walls.eventAccess(member, 'youth')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('gives an information-only group no wall or events, even for admins', async () => {
    const admin = {
      id: 'user-2',
      isSuperAdmin: true,
      roles: [{ name: 'admin', scopes: [] }],
    } as unknown as AuthenticatedUser;
    const walls = service({
      id: 'g1',
      access: 'information-only',
      members: [],
      leaderMember: { userId: 'user-2' },
    });
    await expect(walls.access(admin, 'ushers')).resolves.toMatchObject({
      canView: false,
      canPost: false,
      canModerate: false,
    });
    await expect(walls.posts(admin, 'ushers')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(walls.eventAccess(admin, 'ushers')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('keeps a closed group’s events from non-members', async () => {
    await expect(
      service({ id: 'g1', access: 'closed', members: [] }).eventAccess(
        member,
        'youth',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('treats the leader as a member of a closed group', async () => {
    const access = await service({
      id: 'g1',
      access: 'closed',
      members: [],
      leaderMember: { userId: 'user-1' },
    }).access(member, 'youth');
    expect(access).toMatchObject({
      isMember: true,
      canView: true,
      canPost: true,
      canModerate: true,
    });
  });

  it('treats a group-managing admin as a member', async () => {
    const admin = {
      id: 'user-2',
      roles: [{ name: 'admin', scopes: [{ name: 'groups:members:write' }] }],
      permissionProfiles: [{ scopes: [{ name: 'groups:members:write' }] }],
    } as unknown as AuthenticatedUser;
    await expect(
      service({ id: 'g1', access: 'closed', members: [] }).access(admin, 'y'),
    ).resolves.toMatchObject({ isMember: true, canView: true, canPost: true });
  });

  it('404s for archived or unknown groups', async () => {
    await expect(service(null).access(member, 'gone')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('GroupWallService reactions', () => {
  it('shows reaction counts and your own reaction on top-level posts', async () => {
    const author = {
      id: 'member-2',
      userId: 'user-2',
      firstName: 'Ruth',
      lastName: 'Hart',
      title: null,
      addressByTitle: false,
      photoUrl: null,
    };
    const post = {
      id: 'post-1',
      parentId: null,
      content: 'See you Sunday',
      images: [],
      createdAt: new Date('2027-01-20'),
      author,
    };
    const prisma = {
      group: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'g1',
          access: 'open',
          members: [{ memberId: 'member-1' }],
        }),
      },
      groupPost: {
        findMany: vi
          .fn()
          .mockImplementation(({ where }) => (where.parentId ? [] : [post])),
        count: vi.fn().mockResolvedValue(0),
      },
      feedReaction: {
        groupBy: vi
          .fn()
          .mockResolvedValue([
            { groupPostId: 'post-1', reaction: 'LOVE', _count: { _all: 2 } },
          ]),
        findMany: vi
          .fn()
          .mockResolvedValue([{ groupPostId: 'post-1', reaction: 'LOVE' }]),
      },
    } as unknown as PrismaService;
    const walls = new GroupWallService(prisma, {} as NotificationsService);
    const { items } = await walls.posts(member, 'youth');
    expect(items[0]).toMatchObject({
      reactionCounts: { LOVE: 2, LIKE: 0 },
      myReaction: 'LOVE',
    });
  });
});
