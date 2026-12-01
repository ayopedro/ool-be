import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { FeedService, FeedType } from '../src/feed/feed.service';
import { FeedReactionType } from '../src/generated/prisma/enums';

const databaseUrl = process.env.TEST_DATABASE_URL;
const suffix = randomUUID();

describe.skipIf(!databaseUrl)('feed reactions with PostgreSQL', () => {
  let prisma: PrismaService;
  let service: FeedService;
  let roleId: string;
  let userIds: string[];
  let memberIds: string[];
  let postId: string;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    prisma = new PrismaService(
      new ConfigService<AppConfig, true>(configuration()),
    );
    service = new FeedService(prisma);
    const role = await prisma.role.create({ data: { name: `feed-${suffix}` } });
    roleId = role.id;
    const users = await Promise.all(
      ['one', 'two'].map((name) =>
        prisma.user.create({
          data: {
            email: `${name}-${suffix}@example.test`,
            roles: { connect: { id: roleId } },
            emailVerified: true,
            member: { create: { firstName: name, lastName: 'Member' } },
          },
          include: { member: true },
        }),
      ),
    );
    userIds = users.map((user) => user.id);
    memberIds = users.map((user) => user.member!.id);
    const post = await prisma.memberPost.create({
      data: { authorId: memberIds[0], content: 'Feed reactions test' },
    });
    postId = post.id;
  });

  afterAll(async () => {
    if (prisma) {
      if (userIds)
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      if (roleId) await prisma.role.deleteMany({ where: { id: roleId } });
      await prisma.$disconnect();
    }
    vi.unstubAllEnvs();
  });

  it('paginates by publication time across ties and unknown historical dates', async () => {
    const time = new Date('2099-01-01T00:00:00.000Z');
    const old = new Date('1999-01-01T00:00:00.000Z');
    const ids = Array.from({ length: 5 }, () => randomUUID());
    try {
      await prisma.announcement.createMany({
        data: [
          {
            id: ids[0],
            title: 'Recent',
            body: '',
            status: 'PUBLISHED',
            createdAt: old,
            publishedAt: time,
          },
          {
            id: ids[1],
            title: 'Tie',
            body: '',
            status: 'PUBLISHED',
            createdAt: old,
            publishedAt: time,
          },
          {
            id: ids[2],
            title: 'Unknown 1',
            body: '',
            status: 'PUBLISHED',
            createdAt: time,
          },
          {
            id: ids[3],
            title: 'Unknown 2',
            body: '',
            status: 'PUBLISHED',
            createdAt: time,
          },
        ],
      });
      await prisma.memberPost.create({
        data: {
          id: ids[4],
          authorId: memberIds[0],
          content: 'Tie',
          createdAt: time,
        },
      });
      const seen: { id: string; createdAt: Date | null }[] = [];
      let cursor: string | undefined;
      const cursors = new Set<string>();
      do {
        const page = await service.list(userIds[0], { limit: 2, cursor });
        seen.push(...page.items.filter((item) => ids.includes(item.sourceId)));
        cursor = page.nextCursor ?? undefined;
        if (seen.length > ids.length) throw new Error('Duplicate feed item');
        if (cursor && cursors.has(cursor))
          throw new Error('Repeated feed cursor');
        if (cursor) cursors.add(cursor);
      } while (cursor);

      const knownIds = [
        `ANNOUNCEMENT:${ids[0]}`,
        `ANNOUNCEMENT:${ids[1]}`,
        `MEMBER_POST:${ids[4]}`,
      ]
        .sort()
        .reverse();
      const unknownIds = [`ANNOUNCEMENT:${ids[2]}`, `ANNOUNCEMENT:${ids[3]}`]
        .sort()
        .reverse();
      expect(seen.map((item) => item.id)).toEqual([...knownIds, ...unknownIds]);
      expect(seen.map((item) => item.createdAt)).toEqual([
        time,
        time,
        time,
        null,
        null,
      ]);
    } finally {
      await prisma.announcement.deleteMany({
        where: { id: { in: ids.slice(0, 4) } },
      });
      await prisma.memberPost.deleteMany({ where: { id: ids[4] } });
    }
  });

  it('deduplicates concurrent adds, counts each member, and removes idempotently', async () => {
    await Promise.all(
      Array.from({ length: 10 }, () =>
        service.setReaction(
          userIds[0],
          FeedType.MEMBER_POST,
          postId,
          FeedReactionType.LIKE,
        ),
      ),
    );
    await Promise.all(
      Object.values(FeedReactionType).map((reaction) =>
        service.setReaction(userIds[0], FeedType.MEMBER_POST, postId, reaction),
      ),
    );
    await service.setReaction(
      userIds[1],
      FeedType.MEMBER_POST,
      postId,
      FeedReactionType.LOVE,
    );
    await service.setReaction(
      userIds[0],
      FeedType.MEMBER_POST,
      postId,
      FeedReactionType.PRAY,
    );
    expect(
      await prisma.feedReaction.count({ where: { memberPostId: postId } }),
    ).toBe(2);
    const item = (await service.list(userIds[0], { limit: 50 })).items.find(
      (entry) => entry.id === `MEMBER_POST:${postId}`,
    );
    expect(item).toMatchObject({
      reactionCounts: { LIKE: 0, LOVE: 1, PRAY: 1, CELEBRATE: 0, LAUGH: 0 },
      myReaction: 'PRAY',
    });

    await Promise.all(
      Array.from({ length: 10 }, () =>
        service.setReaction(userIds[0], FeedType.MEMBER_POST, postId, null),
      ),
    );
    expect(
      await prisma.feedReaction.count({ where: { memberPostId: postId } }),
    ).toBe(1);
    const updated = (await service.list(userIds[0], { limit: 50 })).items.find(
      (entry) => entry.id === `MEMBER_POST:${postId}`,
    );
    expect(updated).toMatchObject({
      reactionCounts: { LIKE: 0, LOVE: 1, PRAY: 0, CELEBRATE: 0, LAUGH: 0 },
      myReaction: null,
    });
  });

  it('rejects inaccessible posts and cascades reactions when a post is deleted', async () => {
    await prisma.user.update({
      where: { id: userIds[0] },
      data: { isSuspended: true },
    });
    await expect(
      service.setReaction(
        userIds[1],
        FeedType.MEMBER_POST,
        postId,
        FeedReactionType.LIKE,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await prisma.memberPost.delete({ where: { id: postId } });
    expect(
      await prisma.feedReaction.count({ where: { memberPostId: postId } }),
    ).toBe(0);
  });
});
