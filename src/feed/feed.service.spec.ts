import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { FeedService } from './feed.service';

const userId = '8d1ba26f-d08f-4f4f-9f8c-f2f58ce914a1';
const memberId = '5eafc615-c73c-450f-82dc-3ed431948124';
const fellowshipId = 'd446996c-bfcc-4c79-baa2-5463da9f5236';
const postId = '151f83eb-468b-4fc7-a968-07bb25e27e16';
const createdAt = new Date('2026-11-28T12:00:00.000Z');

describe('FeedService', () => {
  const memberFindUnique = vi.fn();
  const membershipsFindMany = vi.fn();
  const fellowshipsFindMany = vi.fn();
  const announcementsFindMany = vi.fn();
  const recognitionsFindMany = vi.fn();
  const memberPostsFindMany = vi.fn();
  const memberPostsCreate = vi.fn();
  const fellowshipPostsFindMany = vi.fn();
  const memberPostsDeleteMany = vi.fn();

  const prisma = {
    member: { findUnique: memberFindUnique },
    fellowshipMembership: { findMany: membershipsFindMany },
    fellowship: { findMany: fellowshipsFindMany },
    announcement: { findMany: announcementsFindMany },
    recognition: { findMany: recognitionsFindMany },
    memberPost: {
      findMany: memberPostsFindMany,
      create: memberPostsCreate,
      deleteMany: memberPostsDeleteMany,
    },
    fellowshipPost: { findMany: fellowshipPostsFindMany },
  } as unknown as PrismaService;

  let service: FeedService;

  beforeEach(() => {
    vi.resetAllMocks();
    memberFindUnique.mockResolvedValue({ id: memberId });
    membershipsFindMany.mockResolvedValue([{ fellowshipId }]);
    fellowshipsFindMany.mockResolvedValue([]);
    announcementsFindMany.mockResolvedValue([]);
    recognitionsFindMany.mockResolvedValue([]);
    memberPostsFindMany.mockResolvedValue([]);
    memberPostsCreate.mockResolvedValue({
      id: postId,
      content: 'A new post',
      createdAt,
      author: { userId, firstName: 'Alex', lastName: 'Member' },
    });
    fellowshipPostsFindMany.mockResolvedValue([]);
    service = new FeedService(prisma);
  });

  it('merges feed sources and limits fellowship posts to approved memberships', async () => {
    announcementsFindMany.mockResolvedValue([
      {
        id: '384f0916-a732-428e-a37f-9a14d7307384',
        title: 'Sunday service',
        body: 'Join us this Sunday',
        createdAt,
      },
    ]);
    recognitionsFindMany.mockResolvedValue([
      {
        id: '7327b802-4f7f-4cfe-9d8c-f468129af897',
        content: 'Thank you for serving',
        authorName: null,
        recipientName: 'Church members',
        createdAt,
      },
    ]);
    memberPostsFindMany.mockResolvedValue([
      {
        id: postId,
        content: 'Hello everyone',
        createdAt: new Date(createdAt.getTime() - 1000),
        author: {
          userId,
          firstName: 'Alex',
          lastName: 'Member',
        },
      },
    ]);
    fellowshipPostsFindMany.mockResolvedValue([
      {
        id: '7c4c6e9a-86b4-4bd0-9cb1-8c4de2760232',
        content: 'Fellowship update',
        createdAt: new Date(createdAt.getTime() - 2000),
        author: {
          userId: '4f39b468-94d8-458a-9396-65cb68c15204',
          firstName: 'Jordan',
          lastName: 'Member',
        },
        fellowship: { id: fellowshipId, name: 'North Fellowship' },
      },
    ]);

    const result = await service.list(userId, { limit: 2 });

    expect(result.items.map((item) => item.type)).toEqual([
      'RECOGNITION',
      'ANNOUNCEMENT',
    ]);
    expect(result.nextCursor).toBeTruthy();
    expect(result.items[0]).toMatchObject({
      id: 'RECOGNITION:7327b802-4f7f-4cfe-9d8c-f468129af897',
      sourceId: '7327b802-4f7f-4cfe-9d8c-f468129af897',
      author: null,
      recipientName: 'Church members',
    });
    expect(fellowshipPostsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          fellowshipId: { in: [fellowshipId] },
          parentId: null,
        }),
      }),
    );
  });

  it('deletes only posts authored by the requesting member', async () => {
    memberPostsDeleteMany.mockResolvedValue({ count: 0 });

    await expect(service.deletePost(userId, postId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(memberPostsDeleteMany).toHaveBeenCalledWith({
      where: { id: postId, author: { userId } },
    });
  });

  it('creates a member post and marks it as owned by the author', async () => {
    const result = await service.createPost(userId, { content: 'A new post' });

    expect(memberPostsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { authorId: memberId, content: 'A new post' },
      }),
    );
    expect(result).toMatchObject({
      id: `MEMBER_POST:${postId}`,
      sourceId: postId,
      type: 'MEMBER_POST',
      author: { id: userId, displayName: 'Alex Member' },
      isOwner: true,
    });
  });

  it('includes fellowship identifiers only for fellowships the member belongs to', async () => {
    fellowshipPostsFindMany.mockResolvedValue([
      {
        id: '7c4c6e9a-86b4-4bd0-9cb1-8c4de2760232',
        content: 'Fellowship update',
        createdAt,
        author: {
          userId: '4f39b468-94d8-458a-9396-65cb68c15204',
          firstName: 'Jordan',
          lastName: 'Member',
        },
        fellowship: { id: fellowshipId, name: 'North Fellowship' },
      },
    ]);

    const result = await service.list(userId, {});

    expect(result.items[0]).toMatchObject({
      type: 'FELLOWSHIP_POST',
      fellowshipId,
      fellowshipName: 'North Fellowship',
    });
    expect(fellowshipPostsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          fellowshipId: { in: [fellowshipId] },
        }),
      }),
    );
  });

  it('requires a member profile to read the personalized feed', async () => {
    memberFindUnique.mockResolvedValue(null);

    await expect(service.list(userId, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(announcementsFindMany).not.toHaveBeenCalled();
  });

  it('uses the composite cursor to avoid repeating same-time feed entries', async () => {
    const cursor = Buffer.from(
      JSON.stringify({
        createdAt: createdAt.toISOString(),
        type: 'MEMBER_POST',
        sourceId: postId,
      }),
    ).toString('base64url');

    await service.list(userId, { cursor });

    expect(announcementsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          OR: [
            { createdAt: { lt: createdAt } },
            { createdAt },
          ],
        },
      }),
    );
    expect(recognitionsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ createdAt: { lt: createdAt } }] },
      }),
    );
    expect(memberPostsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          author: {
            user: {
              isActive: true,
              isSuspended: false,
              emailVerified: true,
            },
          },
          OR: [
            { createdAt: { lt: createdAt } },
            { createdAt, id: { lt: postId } },
          ],
        },
      }),
    );
  });
});
