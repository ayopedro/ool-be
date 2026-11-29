import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../database/prisma.service';
import { FeedReactionType } from '../generated/prisma/enums';
import { NotificationsService } from '../notifications/notifications.service';
import type { CreateMemberPostDto, FeedQueryDto } from './feed.dto';

export enum FeedType {
  ANNOUNCEMENT = 'ANNOUNCEMENT',
  FELLOWSHIP_POST = 'FELLOWSHIP_POST',
  MEMBER_POST = 'MEMBER_POST',
  RECOGNITION = 'RECOGNITION',
}
const feedTypes = Object.values(FeedType);
const reactionSource = {
  ANNOUNCEMENT: 'announcementId',
  FELLOWSHIP_POST: 'fellowshipPostId',
  MEMBER_POST: 'memberPostId',
  RECOGNITION: 'recognitionId',
} as const;
type FeedCursor = {
  createdAt: string | null;
  type: FeedType;
  sourceId: string;
};
type FeedCursorWhere = {
  OR: (
    { createdAt: { lt: Date } } | { createdAt: Date; id?: { lt: string } }
  )[];
};
type FeedAuthor = { id: string | null; displayName: string | null };
type FeedItem = {
  id: string;
  sourceId: string;
  type: FeedType;
  createdAt: Date | null;
  text: string;
  author: FeedAuthor | null;
  isOwner: boolean;
  title?: string;
  fellowshipId?: string;
  fellowshipName?: string;
  recipientName?: string;
};
type ReactionSource = {
  announcementId: string | null;
  fellowshipPostId: string | null;
  memberPostId: string | null;
  recognitionId: string | null;
};

const activeUser = {
  isActive: true,
  isSuspended: false,
  emailVerified: true,
};

function emptyReactionCounts(): Record<FeedReactionType, number> {
  return { LIKE: 0, LOVE: 0, PRAY: 0, CELEBRATE: 0, LAUGH: 0 };
}

@Injectable()
export class FeedService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  async list(userId: string, query: FeedQueryDto) {
    const member = await this.requireMember(userId);
    const cursor = query.cursor ? this.decodeCursor(query.cursor) : undefined;
    const limit = query.limit ?? 20;

    const fellowshipIds = await this.memberFellowshipIds(member.id);
    const [announcements, recognitions, memberPosts, fellowshipPosts] =
      await Promise.all([
        this.prisma.announcement.findMany({
          where: {
            status: 'PUBLISHED',
            ...(cursor ? this.announcementCursorWhere(cursor) : {}),
          },
          select: { id: true, title: true, body: true, publishedAt: true },
          orderBy: [
            { publishedAt: { sort: 'desc', nulls: 'last' } },
            { id: 'desc' },
          ],
          take: limit + 1,
        }),
        this.prisma.recognition.findMany({
          where: cursor ? this.cursorWhere(cursor, FeedType.RECOGNITION) : {},
          select: {
            id: true,
            content: true,
            authorName: true,
            recipientName: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
        }),
        this.prisma.memberPost.findMany({
          where: {
            author: { user: activeUser },
            ...(cursor ? this.cursorWhere(cursor, FeedType.MEMBER_POST) : {}),
          },
          select: {
            id: true,
            content: true,
            createdAt: true,
            author: {
              select: {
                userId: true,
                firstName: true,
                lastName: true,
              },
            },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
        }),
        fellowshipIds.length
          ? this.prisma.fellowshipPost.findMany({
              where: {
                fellowshipId: { in: fellowshipIds },
                parentId: null,
                author: { user: activeUser },
                ...(cursor
                  ? this.cursorWhere(cursor, FeedType.FELLOWSHIP_POST)
                  : {}),
              },
              select: {
                id: true,
                content: true,
                createdAt: true,
                author: {
                  select: {
                    userId: true,
                    firstName: true,
                    lastName: true,
                  },
                },
                fellowship: { select: { id: true, name: true } },
              },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: limit + 1,
            })
          : Promise.resolve([]),
      ] as const);

    const items: FeedItem[] = [
      ...announcements.map((item): FeedItem => ({
        id: `ANNOUNCEMENT:${item.id}`,
        sourceId: item.id,
        type: FeedType.ANNOUNCEMENT,
        createdAt: item.publishedAt,
        text: item.body,
        title: item.title,
        author: null,
        isOwner: false,
      })),
      ...recognitions.map((item): FeedItem => ({
        id: `RECOGNITION:${item.id}`,
        sourceId: item.id,
        type: FeedType.RECOGNITION,
        createdAt: item.createdAt,
        text: item.content,
        author: item.authorName
          ? { id: null, displayName: item.authorName }
          : null,
        recipientName: item.recipientName,
        isOwner: false,
      })),
      ...memberPosts.map((item): FeedItem => ({
        id: `MEMBER_POST:${item.id}`,
        sourceId: item.id,
        type: FeedType.MEMBER_POST,
        createdAt: item.createdAt,
        text: item.content,
        author: {
          id: item.author.userId,
          displayName:
            `${item.author.firstName} ${item.author.lastName}`.trim(),
        },
        isOwner: item.author.userId === userId,
      })),
      ...fellowshipPosts.map((item): FeedItem => ({
        id: `FELLOWSHIP_POST:${item.id}`,
        sourceId: item.id,
        type: FeedType.FELLOWSHIP_POST,
        createdAt: item.createdAt,
        text: item.content,
        author: {
          id: item.author.userId,
          displayName:
            `${item.author.firstName} ${item.author.lastName}`.trim(),
        },
        fellowshipId: item.fellowship.id,
        fellowshipName: item.fellowship.name,
        isOwner: false,
      })),
    ];

    items.sort((left, right) => {
      if (left.createdAt === null && right.createdAt !== null) return 1;
      if (left.createdAt !== null && right.createdAt === null) return -1;
      const byDate =
        (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0);
      if (byDate) return byDate;
      return right.id < left.id ? -1 : right.id > left.id ? 1 : 0;
    });

    const page = items.slice(0, limit);
    const sources = page.map((item) => ({
      [reactionSource[item.type]]: item.sourceId,
    }));
    const [counts, mine] = sources.length
      ? await Promise.all([
          this.prisma.feedReaction.groupBy({
            by: [
              'announcementId',
              'recognitionId',
              'memberPostId',
              'fellowshipPostId',
              'reaction',
            ],
            where: { OR: sources },
            _count: { _all: true },
          }),
          this.prisma.feedReaction.findMany({
            where: { memberId: member.id, OR: sources },
            select: {
              announcementId: true,
              recognitionId: true,
              memberPostId: true,
              fellowshipPostId: true,
              reaction: true,
            },
          }),
        ])
      : [[], []];
    const countById = new Map<string, Record<FeedReactionType, number>>();
    for (const reaction of counts) {
      const id = this.reactionId(reaction);
      const itemCounts = countById.get(id) ?? emptyReactionCounts();
      itemCounts[reaction.reaction] = reaction._count._all;
      countById.set(id, itemCounts);
    }
    const mineById = new Map(
      mine.map((reaction) => [this.reactionId(reaction), reaction.reaction]),
    );
    const hasMore =
      items.length > limit ||
      announcements.length > limit ||
      recognitions.length > limit ||
      memberPosts.length > limit ||
      fellowshipPosts.length > limit;
    const last = page[page.length - 1];
    return {
      items: page.map((item) => ({
        ...item,
        reactionCounts: countById.get(item.id) ?? emptyReactionCounts(),
        myReaction: mineById.get(item.id) ?? null,
      })),
      nextCursor:
        hasMore && last
          ? this.encodeCursor({
              createdAt: last.createdAt?.toISOString() ?? null,
              type: last.type,
              sourceId: last.sourceId,
            })
          : null,
    };
  }

  async createPost(userId: string, dto: CreateMemberPostDto) {
    const member = await this.requireMember(userId);
    const post = await this.prisma.memberPost.create({
      data: { authorId: member.id, content: dto.content },
      select: {
        id: true,
        content: true,
        createdAt: true,
        author: {
          select: {
            userId: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });
    return {
      id: `MEMBER_POST:${post.id}`,
      sourceId: post.id,
      type: 'MEMBER_POST' as const,
      createdAt: post.createdAt,
      text: post.content,
      author: {
        id: post.author.userId,
        displayName: `${post.author.firstName} ${post.author.lastName}`.trim(),
      },
      isOwner: true,
      reactionCounts: emptyReactionCounts(),
      myReaction: null,
    };
  }

  async setReaction(
    userId: string,
    type: FeedType,
    sourceId: string,
    reaction: FeedReactionType | null,
  ) {
    const member = await this.requireMember(userId);
    let visible: {
      id: string;
      fellowshipId?: string;
      author?: { userId: string };
    } | null;
    switch (type) {
      case FeedType.ANNOUNCEMENT:
        visible = await this.prisma.announcement.findFirst({
          where: { id: sourceId, status: 'PUBLISHED' },
          select: { id: true },
        });
        break;
      case FeedType.RECOGNITION:
        visible = await this.prisma.recognition.findUnique({
          where: { id: sourceId },
          select: { id: true },
        });
        break;
      case FeedType.MEMBER_POST:
        visible = await this.prisma.memberPost.findFirst({
          where: { id: sourceId, author: { user: activeUser } },
          select: { id: true, author: { select: { userId: true } } },
        });
        break;
      case FeedType.FELLOWSHIP_POST:
        visible = await this.prisma.fellowshipPost.findFirst({
          where: {
            id: sourceId,
            fellowshipId: { in: await this.memberFellowshipIds(member.id) },
            parentId: null,
            author: { user: activeUser },
          },
          select: {
            id: true,
            fellowshipId: true,
            author: { select: { userId: true } },
          },
        });
        break;
    }
    if (!visible) throw new NotFoundException('Feed item not found');
    const source = { [reactionSource[type]]: sourceId };
    if (reaction !== null) {
      const where = {
        ANNOUNCEMENT: {
          memberId_announcementId: {
            memberId: member.id,
            announcementId: sourceId,
          },
        },
        RECOGNITION: {
          memberId_recognitionId: {
            memberId: member.id,
            recognitionId: sourceId,
          },
        },
        MEMBER_POST: {
          memberId_memberPostId: {
            memberId: member.id,
            memberPostId: sourceId,
          },
        },
        FELLOWSHIP_POST: {
          memberId_fellowshipPostId: {
            memberId: member.id,
            fellowshipPostId: sourceId,
          },
        },
      }[type];
      const existing = await this.prisma.feedReaction.findUnique({
        where,
        select: { reaction: true },
      });
      await this.prisma.feedReaction.upsert({
        where,
        create: { memberId: member.id, ...source, reaction },
        update: { reaction },
      });
      if (
        existing?.reaction !== reaction &&
        visible.author &&
        visible.author.userId !== userId &&
        (type === FeedType.MEMBER_POST || type === FeedType.FELLOWSHIP_POST)
      ) {
        await this.notifications.reacted({
          recipientUserId: visible.author.userId,
          actorMemberId: member.id,
          actorName: `${member.firstName} ${member.lastName}`.trim(),
          kind: type,
          id: sourceId,
          fellowshipId: visible.fellowshipId,
        });
      }
    } else {
      await this.prisma.feedReaction.deleteMany({
        where: { memberId: member.id, ...source },
      });
    }
  }

  private reactionId(reaction: ReactionSource) {
    for (const type of feedTypes) {
      const sourceId = reaction[reactionSource[type]];
      if (sourceId) return `${type}:${sourceId}`;
    }
    throw new Error('Feed reaction has no source');
  }

  async deletePost(userId: string, sourceId: string, asModerator = false) {
    const result = await this.prisma.memberPost.deleteMany({
      where: asModerator
        ? { id: sourceId }
        : { id: sourceId, author: { userId } },
    });
    if (!result.count) throw new NotFoundException('Post not found');
  }

  private async requireMember(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!member) throw new ForbiddenException('A member profile is required');
    return member;
  }

  private async memberFellowshipIds(memberId: string) {
    const [memberships, ledFellowships] = await Promise.all([
      this.prisma.fellowshipMembership.findMany({
        where: { memberId },
        select: { fellowshipId: true },
      }),
      this.prisma.fellowship.findMany({
        where: { leaderMemberId: memberId },
        select: { id: true },
      }),
    ]);
    return [
      ...new Set([
        ...memberships.map((membership) => membership.fellowshipId),
        ...ledFellowships.map((fellowship) => fellowship.id),
      ]),
    ];
  }

  private cursorWhere(cursor: FeedCursor, type: FeedType): FeedCursorWhere {
    if (cursor.createdAt === null) return { OR: [] };
    const equalDate =
      type < cursor.type
        ? [{ createdAt: new Date(cursor.createdAt) }]
        : type === cursor.type
          ? [
              {
                createdAt: new Date(cursor.createdAt),
                id: { lt: cursor.sourceId },
              },
            ]
          : [];
    return {
      OR: [{ createdAt: { lt: new Date(cursor.createdAt) } }, ...equalDate],
    };
  }

  private announcementCursorWhere(cursor: FeedCursor) {
    if (cursor.createdAt === null) {
      return { publishedAt: null, id: { lt: cursor.sourceId } };
    }
    const date = new Date(cursor.createdAt);
    const equalDate =
      FeedType.ANNOUNCEMENT < cursor.type
        ? [{ publishedAt: date }]
        : cursor.type === FeedType.ANNOUNCEMENT
          ? [{ publishedAt: date, id: { lt: cursor.sourceId } }]
          : [];
    return {
      OR: [{ publishedAt: { lt: date } }, ...equalDate, { publishedAt: null }],
    };
  }

  private encodeCursor(cursor: FeedCursor) {
    return Buffer.from(JSON.stringify(cursor)).toString('base64url');
  }

  private decodeCursor(token: string): FeedCursor {
    try {
      const value: unknown = JSON.parse(
        Buffer.from(token, 'base64url').toString('utf8'),
      );
      if (!value || typeof value !== 'object') throw new Error();
      const cursor = value as Record<string, unknown>;
      if (
        (cursor.createdAt !== null &&
          (typeof cursor.createdAt !== 'string' ||
            Number.isNaN(new Date(cursor.createdAt).getTime()))) ||
        typeof cursor.type !== 'string' ||
        !feedTypes.includes(cursor.type as FeedType) ||
        (cursor.createdAt === null && cursor.type !== FeedType.ANNOUNCEMENT) ||
        typeof cursor.sourceId !== 'string' ||
        !isUUID(cursor.sourceId)
      ) {
        throw new Error();
      }
      return cursor as FeedCursor;
    } catch {
      throw new BadRequestException('Invalid cursor');
    }
  }
}
