import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { FeedReactionType } from '../generated/prisma/enums';
import type { NotificationsService } from '../notifications/notifications.service';
import { FeedService, FeedType } from './feed.service';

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
  const announcementsFindFirst = vi.fn();
  const recognitionsFindUnique = vi.fn();
  const memberPostsFindFirst = vi.fn();
  const fellowshipPostsFindFirst = vi.fn();
  const reactionsGroupBy = vi.fn();
  const reactionsFindMany = vi.fn();
  const reactionsUpsert = vi.fn();
  const reactionsDeleteMany = vi.fn();
  const reactionsFindUnique = vi.fn();
  const reacted = vi.fn();
  const commented = vi.fn();
  const mentioned = vi.fn();
  const commentsGroupBy = vi.fn();
  const commentsFindMany = vi.fn();
  const commentsFindFirst = vi.fn();
  const commentsFindUnique = vi.fn();
  const commentsCreate = vi.fn();
  const commentsDelete = vi.fn();
  const commentReactionsGroupBy = vi.fn();
  const commentReactionsFindMany = vi.fn();
  const commentReactionsFindUnique = vi.fn();
  const commentReactionsUpsert = vi.fn();
  const commentReactionsDeleteMany = vi.fn();
  const commentReacted = vi.fn();

  const prisma = {
    member: { findUnique: memberFindUnique },
    fellowshipMembership: { findMany: membershipsFindMany },
    fellowship: { findMany: fellowshipsFindMany },
    announcement: {
      findMany: announcementsFindMany,
      findFirst: announcementsFindFirst,
    },
    recognition: {
      findMany: recognitionsFindMany,
      findFirst: recognitionsFindUnique,
    },
    memberPost: {
      findMany: memberPostsFindMany,
      findFirst: memberPostsFindFirst,
      create: memberPostsCreate,
      deleteMany: memberPostsDeleteMany,
    },
    fellowshipPost: {
      findMany: fellowshipPostsFindMany,
      findFirst: fellowshipPostsFindFirst,
    },
    feedReaction: {
      groupBy: reactionsGroupBy,
      findMany: reactionsFindMany,
      upsert: reactionsUpsert,
      findUnique: reactionsFindUnique,
      deleteMany: reactionsDeleteMany,
    },
    feedComment: {
      groupBy: commentsGroupBy,
      findMany: commentsFindMany,
      findFirst: commentsFindFirst,
      findUnique: commentsFindUnique,
      create: commentsCreate,
      delete: commentsDelete,
    },
    feedCommentReaction: {
      groupBy: commentReactionsGroupBy,
      findMany: commentReactionsFindMany,
      findUnique: commentReactionsFindUnique,
      upsert: commentReactionsUpsert,
      deleteMany: commentReactionsDeleteMany,
    },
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
    reactionsGroupBy.mockResolvedValue([]);
    reactionsFindMany.mockResolvedValue([]);
    commentsGroupBy.mockResolvedValue([]);
    commentsFindMany.mockResolvedValue([]);
    commentReactionsGroupBy.mockResolvedValue([]);
    commentReactionsFindMany.mockResolvedValue([]);
    service = new FeedService(prisma, {
      reacted,
      commented,
      mentioned,
      commentReacted,
    } as unknown as NotificationsService);
  });

  it('lists only my own posts when asked', async () => {
    memberPostsFindMany.mockResolvedValue([
      {
        id: postId,
        content: 'Mine',
        createdAt,
        author: { userId, firstName: 'Alex', lastName: 'Member' },
      },
    ]);
    const result = await service.list(userId, { mine: true });
    expect(announcementsFindMany).not.toHaveBeenCalled();
    expect(recognitionsFindMany).not.toHaveBeenCalled();
    expect(memberPostsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          author: expect.objectContaining({ userId }),
        }),
      }),
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ sourceId: postId, isOwner: true });
  });

  it('returns a single item with its counts, or 404 when it is not visible', async () => {
    memberPostsFindMany.mockResolvedValue([
      {
        id: postId,
        content: 'Hello',
        createdAt,
        author: { userId: 'someone', firstName: 'Sam', lastName: 'A' },
      },
    ]);
    commentsGroupBy.mockResolvedValue([
      {
        announcementId: null,
        recognitionId: null,
        memberPostId: postId,
        _count: { _all: 4 },
      },
    ]);
    const item = await service.item(userId, FeedType.MEMBER_POST, postId);
    expect(memberPostsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: postId }),
      }),
    );
    expect(announcementsFindMany).not.toHaveBeenCalled();
    expect(item).toMatchObject({ sourceId: postId, commentCount: 4 });

    memberPostsFindMany.mockResolvedValue([]);
    await expect(
      service.item(userId, FeedType.MEMBER_POST, postId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('merges feed sources and limits fellowship posts to approved memberships', async () => {
    announcementsFindMany.mockResolvedValue([
      {
        id: '384f0916-a732-428e-a37f-9a14d7307384',
        title: 'Sunday service',
        body: 'Join us this Sunday',
        publishedAt: createdAt,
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

  it('lets moderators delete any member post', async () => {
    memberPostsDeleteMany.mockResolvedValue({ count: 1 });

    await service.deletePost(userId, postId, true);
    expect(memberPostsDeleteMany).toHaveBeenCalledWith({
      where: { id: postId },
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
      reactionCounts: { LIKE: 0, LOVE: 0, PRAY: 0, CELEBRATE: 0, LAUGH: 0 },
      myReaction: null,
    });
  });

  it('returns counts and the viewer reaction only for the selected page', async () => {
    memberPostsFindMany.mockResolvedValue([
      {
        id: postId,
        content: 'Hello',
        createdAt,
        author: { userId, firstName: 'Alex', lastName: 'Member' },
      },
    ]);
    const source = {
      announcementId: null,
      recognitionId: null,
      memberPostId: postId,
      fellowshipPostId: null,
    };
    reactionsGroupBy.mockResolvedValue([
      { ...source, reaction: FeedReactionType.LIKE, _count: { _all: 2 } },
      { ...source, reaction: FeedReactionType.LOVE, _count: { _all: 1 } },
    ]);
    reactionsFindMany.mockResolvedValue([
      { ...source, reaction: FeedReactionType.LOVE },
    ]);
    const result = await service.list(userId, {});
    expect(result.items[0]).toMatchObject({
      reactionCounts: { LIKE: 2, LOVE: 1, PRAY: 0, CELEBRATE: 0, LAUGH: 0 },
      myReaction: FeedReactionType.LOVE,
    });
    expect(reactionsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { memberId, OR: [{ memberPostId: postId }] },
      }),
    );
  });

  it.each([
    [FeedType.ANNOUNCEMENT, 'announcementId', announcementsFindFirst],
    [FeedType.RECOGNITION, 'recognitionId', recognitionsFindUnique],
    [FeedType.MEMBER_POST, 'memberPostId', memberPostsFindFirst],
    [FeedType.FELLOWSHIP_POST, 'fellowshipPostId', fellowshipPostsFindFirst],
  ])(
    'adds and removes reactions on visible %s items',
    async (type, field, find) => {
      find.mockResolvedValue({ id: postId });
      await service.setReaction(userId, type, postId, FeedReactionType.LOVE);
      await service.setReaction(userId, type, postId, null);
      expect(reactionsUpsert).toHaveBeenCalledWith({
        where: { [`memberId_${field}`]: { memberId, [field]: postId } },
        create: { memberId, [field]: postId, reaction: FeedReactionType.LOVE },
        update: { reaction: FeedReactionType.LOVE },
      });
      expect(reactionsDeleteMany).toHaveBeenCalledWith({
        where: { memberId, [field]: postId },
      });
    },
  );

  it.each([
    [FeedType.ANNOUNCEMENT, announcementsFindFirst],
    [FeedType.RECOGNITION, recognitionsFindUnique],
    [FeedType.MEMBER_POST, memberPostsFindFirst],
    [FeedType.FELLOWSHIP_POST, fellowshipPostsFindFirst],
  ])('does not react to an inaccessible %s item', async (type, find) => {
    find.mockResolvedValue(null);
    await expect(
      service.setReaction(userId, type, postId, FeedReactionType.LIKE),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.setReaction(userId, type, postId, null),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(reactionsUpsert).not.toHaveBeenCalled();
    expect(reactionsDeleteMany).not.toHaveBeenCalled();
  });

  it.each([
    [FeedType.MEMBER_POST, memberPostsFindFirst],
    [FeedType.FELLOWSHIP_POST, fellowshipPostsFindFirst],
  ])(
    'notifies the %s author only when someone else reacts',
    async (type, find) => {
      const authorId = '0c9e6f1e-5d7c-4a38-a1c2-3a8e8c7f6b10';
      find.mockResolvedValue({
        id: postId,
        fellowshipId,
        author: { userId: authorId },
      });
      reactionsFindUnique.mockResolvedValue(null);
      await service.setReaction(userId, type, postId, FeedReactionType.LOVE);
      expect(reacted).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: authorId,
          kind: type,
          id: postId,
        }),
      );

      reacted.mockClear();
      reactionsFindUnique.mockResolvedValue({
        reaction: FeedReactionType.LOVE,
      });
      await service.setReaction(userId, type, postId, FeedReactionType.LOVE);
      find.mockResolvedValue({ id: postId, author: { userId } });
      reactionsFindUnique.mockResolvedValue(null);
      await service.setReaction(userId, type, postId, FeedReactionType.LOVE);
      await service.setReaction(userId, type, postId, null);
      expect(reacted).not.toHaveBeenCalled();
    },
  );

  it('lists who reacted to a post they can see, without blocked or departed members', async () => {
    memberPostsFindFirst.mockResolvedValue({ id: postId, author: { userId } });
    reactionsFindMany.mockResolvedValue([
      {
        reaction: 'LIKE',
        memberId,
        member: { firstName: 'Ruth', lastName: 'Carter', photoUrl: null },
      },
      {
        reaction: 'PRAY',
        memberId: 'other-member',
        member: {
          firstName: 'David',
          lastName: 'Hughes',
          title: 'Deacon',
          addressByTitle: true,
          photoUrl: 'https://example.org/d.jpg',
        },
      },
    ]);

    const result = await service.listReactions(
      userId,
      FeedType.MEMBER_POST,
      postId,
    );

    expect(reactionsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          memberPostId: postId,
          member: expect.objectContaining({ user: expect.anything() }),
        }),
        take: 500,
      }),
    );
    expect(result).toEqual([
      {
        reaction: 'LIKE',
        member: { id: memberId, displayName: 'Ruth Carter', photoUrl: null },
        isMe: true,
      },
      {
        reaction: 'PRAY',
        member: {
          id: 'other-member',
          displayName: expect.stringContaining('David Hughes'),
          photoUrl: 'https://example.org/d.jpg',
        },
        isMe: false,
      },
    ]);
  });

  it('does not list reactions on a post they cannot see', async () => {
    memberPostsFindFirst.mockResolvedValue(null);
    await expect(
      service.listReactions(userId, FeedType.MEMBER_POST, postId),
    ).rejects.toThrow('Feed item not found');
    expect(reactionsFindMany).not.toHaveBeenCalled();
  });

  it('requires a member profile to change reactions', async () => {
    memberFindUnique.mockResolvedValue(null);
    await expect(
      service.setReaction(
        userId,
        FeedType.MEMBER_POST,
        postId,
        FeedReactionType.LIKE,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(reactionsUpsert).not.toHaveBeenCalled();
  });

  it('enforces the feed visibility predicates when reacting', async () => {
    announcementsFindFirst.mockResolvedValue({ id: postId });
    memberPostsFindFirst.mockResolvedValue({ id: postId });
    fellowshipPostsFindFirst.mockResolvedValue({ id: postId });
    await service.setReaction(
      userId,
      FeedType.ANNOUNCEMENT,
      postId,
      FeedReactionType.LIKE,
    );
    await service.setReaction(
      userId,
      FeedType.MEMBER_POST,
      postId,
      FeedReactionType.LIKE,
    );
    await service.setReaction(
      userId,
      FeedType.FELLOWSHIP_POST,
      postId,
      FeedReactionType.LIKE,
    );
    expect(announcementsFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: postId, status: 'PUBLISHED' } }),
    );
    expect(memberPostsFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: postId,
          author: {
            user: { isActive: true, isSuspended: false, emailVerified: true },
          },
        },
      }),
    );
    expect(fellowshipPostsFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: postId,
          fellowshipId: { in: [fellowshipId] },
          parentId: null,
          author: {
            user: { isActive: true, isSuspended: false, emailVerified: true },
          },
        },
      }),
    );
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
            { publishedAt: { lt: createdAt } },
            { publishedAt: createdAt },
            { publishedAt: null },
          ],
        },
      }),
    );
    expect(recognitionsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          hiddenForPrivateGroup: false,
          OR: [{ createdAt: { lt: createdAt } }],
        },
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
            // People the viewer blocked are left out.
            blockedBy: { none: { blockerUserId: userId } },
          },
          OR: [
            { createdAt: { lt: createdAt } },
            { createdAt, id: { lt: postId } },
          ],
        },
      }),
    );
  });

  it('uses publication time for feed ordering and puts unknown times last', async () => {
    const publishedAt = new Date(createdAt.getTime() + 1000);
    announcementsFindMany.mockResolvedValue([
      { id: postId, title: 'Published', body: 'Later', publishedAt },
      {
        id: '384f0916-a732-428e-a37f-9a14d7307384',
        title: 'Historical',
        body: 'Unknown',
        publishedAt: null,
      },
    ]);
    memberPostsFindMany.mockResolvedValue([
      {
        id: postId,
        content: 'Post',
        createdAt,
        author: { userId, firstName: 'Alex', lastName: 'Member' },
      },
    ]);

    const result = await service.list(userId, {});

    expect(result.items.map((item) => [item.type, item.createdAt])).toEqual([
      ['ANNOUNCEMENT', publishedAt],
      ['MEMBER_POST', createdAt],
      ['ANNOUNCEMENT', null],
    ]);
    expect(announcementsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { publishedAt: { sort: 'desc', nulls: 'last' } },
          { id: 'desc' },
        ],
      }),
    );
  });

  it('continues from an unknown publication time using its id only', async () => {
    const cursor = Buffer.from(
      JSON.stringify({
        createdAt: null,
        type: 'ANNOUNCEMENT',
        sourceId: postId,
      }),
    ).toString('base64url');
    await service.list(userId, { cursor });
    expect(announcementsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          publishedAt: null,
          id: { lt: postId },
        },
      }),
    );
    expect(recognitionsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { hiddenForPrivateGroup: false, OR: [] },
      }),
    );
  });

  it('uses the announcement id as a tie breaker at a known publication time', async () => {
    const cursor = Buffer.from(
      JSON.stringify({
        createdAt: createdAt.toISOString(),
        type: 'ANNOUNCEMENT',
        sourceId: postId,
      }),
    ).toString('base64url');
    await service.list(userId, { cursor });
    expect(announcementsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'PUBLISHED',
          OR: [
            { publishedAt: { lt: createdAt } },
            { publishedAt: createdAt, id: { lt: postId } },
            { publishedAt: null },
          ],
        },
      }),
    );
  });

  it('encodes an unknown timestamp in the next cursor and rejects it for other types', async () => {
    announcementsFindMany.mockResolvedValue([
      { id: postId, title: 'Old', body: '', publishedAt: null },
      {
        id: '051f83eb-468b-4fc7-a968-07bb25e27e16',
        title: 'Older',
        body: '',
        publishedAt: null,
      },
    ]);
    const result = await service.list(userId, { limit: 1 });
    expect(
      JSON.parse(Buffer.from(result.nextCursor!, 'base64url').toString()),
    ).toEqual({
      createdAt: null,
      type: 'ANNOUNCEMENT',
      sourceId: postId,
    });
    const invalid = Buffer.from(
      JSON.stringify({
        createdAt: null,
        type: 'MEMBER_POST',
        sourceId: postId,
      }),
    ).toString('base64url');
    await expect(service.list(userId, { cursor: invalid })).rejects.toThrow(
      'Invalid cursor',
    );
  });

  describe('comments', () => {
    const commentId = '0b7d4b0e-2b8e-4a8c-9f55-4f8f2f3a0c11';
    const authorUserId = 'a0f9c1d2-1111-4c2b-8d3e-1234567890ab';
    const row = (id: string, minutes: number, owner = memberId) => ({
      id,
      body: `Comment ${id}`,
      createdAt: new Date(createdAt.getTime() + minutes * 60_000),
      memberId: owner,
      member: { firstName: 'Alex', lastName: 'Member' },
    });

    beforeEach(() => {
      memberFindUnique.mockResolvedValue({
        id: memberId,
        firstName: 'Alex',
        lastName: 'Member',
      });
      memberPostsFindFirst.mockResolvedValue({
        id: postId,
        author: { userId: authorUserId },
      });
    });

    it('adds a comment and notifies the post author', async () => {
      commentsCreate.mockResolvedValue(row(commentId, 0));
      const comment = await service.createComment(
        userId,
        FeedType.MEMBER_POST,
        postId,
        'Amen!',
      );
      expect(commentsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { memberId, body: 'Amen!', memberPostId: postId },
        }),
      );
      expect(commented).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: authorUserId,
          id: postId,
          preview: 'Amen!',
        }),
      );
      expect(comment).toMatchObject({
        id: commentId,
        isOwner: true,
        canDelete: true,
        author: { displayName: 'Alex Member' },
      });
    });

    it('notifies people mentioned in a comment and keeps the preview readable', async () => {
      const mentionedId = '0d9f2c3e-1111-4a5b-8c9d-000000000009';
      const body = `Happy birthday @[Grace Eze](${mentionedId})!`;
      commentsCreate.mockResolvedValue(row(commentId, 0));
      await service.createComment(userId, FeedType.MEMBER_POST, postId, body);
      expect(mentioned).toHaveBeenCalledWith(
        expect.objectContaining({
          memberIds: [mentionedId],
          actorMemberId: memberId,
          kind: 'MEMBER_POST',
          id: postId,
          preview: 'Happy birthday @Grace Eze!',
          inComment: true,
        }),
      );
      expect(commented).toHaveBeenCalledWith(
        expect.objectContaining({ preview: 'Happy birthday @Grace Eze!' }),
      );
    });

    it('does not notify people commenting on their own post', async () => {
      memberPostsFindFirst.mockResolvedValue({
        id: postId,
        author: { userId },
      });
      commentsCreate.mockResolvedValue(row(commentId, 0));
      await service.createComment(
        userId,
        FeedType.MEMBER_POST,
        postId,
        'Thanks all',
      );
      expect(commented).not.toHaveBeenCalled();
    });

    it('rejects comments on fellowship posts and items the member cannot see', async () => {
      fellowshipPostsFindFirst.mockResolvedValue({
        id: postId,
        fellowshipId,
        author: { userId: authorUserId },
      });
      await expect(
        service.createComment(userId, FeedType.FELLOWSHIP_POST, postId, 'Hi'),
      ).rejects.toThrow('Comments are not available');
      memberPostsFindFirst.mockResolvedValue(null);
      await expect(
        service.createComment(userId, FeedType.MEMBER_POST, postId, 'Hi'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(commentsCreate).not.toHaveBeenCalled();
    });

    it('lists the newest page oldest first and says when there are earlier comments', async () => {
      const rows = Array.from({ length: 21 }, (_, index) =>
        row(
          `c${String(20 - index).padStart(2, '0')}`,
          20 - index,
          index === 0 ? memberId : 'someone-else',
        ),
      );
      commentsFindMany.mockResolvedValue(rows);
      const result = await service.listComments(
        userId,
        FeedType.MEMBER_POST,
        postId,
        {},
      );
      expect(result.hasEarlier).toBe(true);
      expect(result.items).toHaveLength(20);
      expect(result.items.at(-1)).toMatchObject({
        id: 'c20',
        isOwner: true,
        canDelete: true,
      });
      expect(result.items[0]).toMatchObject({
        id: 'c01',
        isOwner: false,
        canDelete: false,
      });
    });

    it('honours a smaller limit for feed previews', async () => {
      commentsFindMany.mockResolvedValue(
        Array.from({ length: 3 }, (_, index) =>
          row(`c${index}`, 3 - index, 'someone-else'),
        ),
      );
      const result = await service.listComments(
        userId,
        FeedType.MEMBER_POST,
        postId,
        { limit: 2 },
      );
      expect(commentsFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 3 }),
      );
      expect(result.items.map((item) => item.id)).toEqual(['c1', 'c0']);
      expect(result.hasEarlier).toBe(true);
    });

    it('shows reaction counts on comments and notifies a comment author once', async () => {
      commentsFindMany.mockResolvedValue([row('c1', 1, 'someone-else')]);
      commentReactionsGroupBy.mockResolvedValue([
        { commentId: 'c1', reaction: 'LOVE', _count: { _all: 3 } },
      ]);
      commentReactionsFindMany.mockResolvedValue([
        { commentId: 'c1', reaction: 'LOVE' },
      ]);
      const page = await service.listComments(
        userId,
        FeedType.MEMBER_POST,
        postId,
        {},
      );
      expect(page.items[0]).toMatchObject({
        reactionCounts: { LOVE: 3, LIKE: 0 },
        myReaction: 'LOVE',
      });

      commentsFindFirst.mockResolvedValue({
        id: commentId,
        memberPostId: postId,
        recognitionId: null,
        member: { userId: 'comment-author' },
      });
      commentReactionsFindUnique.mockResolvedValue(null);
      await service.setCommentReaction(userId, commentId, 'PRAY');
      expect(commentReactionsUpsert).toHaveBeenCalled();
      expect(commentReacted).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientUserId: 'comment-author',
          kind: 'MEMBER_POST',
          id: postId,
        }),
      );
      commentReacted.mockClear();
      commentReactionsFindUnique.mockResolvedValue({ reaction: 'PRAY' });
      await service.setCommentReaction(userId, commentId, 'LOVE');
      expect(commentReacted).not.toHaveBeenCalled();
    });

    it('does not take comments on announcements', async () => {
      await expect(
        service.listComments(userId, FeedType.ANNOUNCEMENT, postId, {}),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lets the post author and moderators delete other people’s comments', async () => {
      commentsFindUnique.mockResolvedValue({
        member: { userId: 'someone-else' },
        memberPost: { author: { userId } },
      });
      await service.deleteComment(userId, commentId);
      expect(commentsDelete).toHaveBeenCalledWith({ where: { id: commentId } });

      commentsFindUnique.mockResolvedValue({
        member: { userId: 'someone-else' },
        memberPost: null,
      });
      await expect(
        service.deleteComment(userId, commentId),
      ).rejects.toBeInstanceOf(NotFoundException);
      await service.deleteComment(userId, commentId, true);
      expect(commentsDelete).toHaveBeenCalledTimes(2);
    });
  });
});
