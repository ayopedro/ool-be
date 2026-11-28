import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../database/prisma.service';
import type { CreateMemberPostDto, FeedQueryDto } from './feed.dto';

const feedTypes = [
  'ANNOUNCEMENT',
  'FELLOWSHIP_POST',
  'MEMBER_POST',
  'RECOGNITION',
] as const;

type FeedType = (typeof feedTypes)[number];
type FeedCursor = {
  createdAt: string;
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
  createdAt: Date;
  text: string;
  author: FeedAuthor | null;
  isOwner: boolean;
  title?: string;
  fellowshipId?: string;
  fellowshipName?: string;
  recipientName?: string;
};

const activeUser = {
  isActive: true,
  isSuspended: false,
  emailVerified: true,
};

@Injectable()
export class FeedService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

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
            ...(cursor ? this.cursorWhere(cursor, 'ANNOUNCEMENT') : {}),
          },
          select: { id: true, title: true, body: true, createdAt: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
        }),
        this.prisma.recognition.findMany({
          where: cursor ? this.cursorWhere(cursor, 'RECOGNITION') : {},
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
            ...(cursor ? this.cursorWhere(cursor, 'MEMBER_POST') : {}),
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
                ...(cursor ? this.cursorWhere(cursor, 'FELLOWSHIP_POST') : {}),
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
        type: 'ANNOUNCEMENT',
        createdAt: item.createdAt,
        text: item.body,
        title: item.title,
        author: null,
        isOwner: false,
      })),
      ...recognitions.map((item): FeedItem => ({
        id: `RECOGNITION:${item.id}`,
        sourceId: item.id,
        type: 'RECOGNITION',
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
        type: 'MEMBER_POST',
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
        type: 'FELLOWSHIP_POST',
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
      const byDate = right.createdAt.getTime() - left.createdAt.getTime();
      if (byDate) return byDate;
      return right.id < left.id ? -1 : right.id > left.id ? 1 : 0;
    });

    const page = items.slice(0, limit);
    const hasMore =
      items.length > limit ||
      announcements.length > limit ||
      recognitions.length > limit ||
      memberPosts.length > limit ||
      fellowshipPosts.length > limit;
    const last = page[page.length - 1];
    return {
      items: page,
      nextCursor:
        hasMore && last
          ? this.encodeCursor({
              createdAt: last.createdAt.toISOString(),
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
    };
  }

  async deletePost(userId: string, sourceId: string) {
    const result = await this.prisma.memberPost.deleteMany({
      where: { id: sourceId, author: { userId } },
    });
    if (!result.count) throw new NotFoundException('Post not found');
  }

  private async requireMember(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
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
        typeof cursor.createdAt !== 'string' ||
        Number.isNaN(new Date(cursor.createdAt).getTime()) ||
        typeof cursor.type !== 'string' ||
        !feedTypes.includes(cursor.type as FeedType) ||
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
