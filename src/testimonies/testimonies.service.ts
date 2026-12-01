import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ForbiddenException } from '@nestjs/common';
import type { FeedQueryDto } from '../feed/feed.dto';
import { PrismaService } from '../database/prisma.service';
import { FeedReactionType } from '../generated/prisma/enums';
import { NotificationsService } from '../notifications/notifications.service';
import { SubmitTestimonyDto } from './testimonies.dto';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

const author = { id: true, firstName: true, lastName: true } as const;
const moderationSelect = {
  id: true,
  content: true,
  anonymous: true,
  status: true,
  createdAt: true,
  author: { select: author },
} as const;

@Injectable()
export class TestimoniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async wall(userId: string, query: FeedQueryDto = {}) {
    const member = await this.requireMember(userId);
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const cursor = query.cursor ? this.decodeCursor(query.cursor) : undefined;
    const found = await this.prisma.testimony.findMany({
      where: {
        AND: [
          { OR: [{ status: 'APPROVED' }, { authorId: member.id }] },
          ...(cursor
            ? [
                {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                },
              ]
            : []),
        ],
      },
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        content: true,
        anonymous: true,
        status: true,
        createdAt: true,
        authorId: true,
        author: { select: { firstName: true, lastName: true } },
      },
    });
    const items = found.slice(0, limit);
    const last = items[items.length - 1];
    const nextCursor =
      found.length > limit
        ? Buffer.from(
            JSON.stringify({
              createdAt: last.createdAt.toISOString(),
              id: last.id,
            }),
          ).toString('base64url')
        : null;
    const sources = items.map(({ id }) => ({ testimonyId: id }));
    const [counts, mine] = items.length
      ? await Promise.all([
          this.prisma.feedReaction.groupBy({
            by: ['testimonyId', 'reaction'],
            where: { OR: sources },
            _count: { _all: true },
          }),
          this.prisma.feedReaction.findMany({
            where: { memberId: member.id, OR: sources },
            select: { testimonyId: true, reaction: true },
          }),
        ])
      : [[], []];
    const countById = new Map<string, Record<FeedReactionType, number>>();
    for (const row of counts) {
      if (!row.testimonyId) continue;
      const itemCounts =
        countById.get(row.testimonyId) ?? this.emptyReactionCounts();
      itemCounts[row.reaction] = row._count._all;
      countById.set(row.testimonyId, itemCounts);
    }
    const mineById = new Map(
      mine.map((row) => [row.testimonyId, row.reaction]),
    );
    const mapped = items.map((item) => {
      const isOwner = item.authorId === member.id;
      return {
        id: item.id,
        content: item.content,
        authorName:
          item.anonymous && !isOwner
            ? null
            : `${item.author.firstName} ${item.author.lastName}`,
        anonymous: item.anonymous,
        status: item.status,
        isOwner,
        createdAt: item.createdAt,
        reactionCounts: countById.get(item.id) ?? this.emptyReactionCounts(),
        myReaction: mineById.get(item.id) ?? null,
      };
    });
    return { items: mapped, nextCursor };
  }

  private decodeCursor(token: string): { createdAt: Date; id: string } {
    try {
      const value: unknown = JSON.parse(
        Buffer.from(token, 'base64url').toString('utf8'),
      );
      const cursor = value as { createdAt?: unknown; id?: unknown };
      const createdAt = new Date(String(cursor.createdAt));
      if (
        !cursor ||
        typeof cursor.id !== 'string' ||
        typeof cursor.createdAt !== 'string' ||
        Number.isNaN(createdAt.getTime())
      ) {
        throw new Error();
      }
      return { createdAt, id: cursor.id };
    } catch {
      throw new BadRequestException('Invalid cursor');
    }
  }

  async setReaction(
    userId: string,
    testimonyId: string,
    reaction: FeedReactionType | null,
  ) {
    const member = await this.requireMember(userId);
    const testimony = await this.prisma.testimony.findFirst({
      where: { id: testimonyId, status: 'APPROVED' },
      select: { id: true, author: { select: { userId: true } } },
    });
    if (!testimony) throw new NotFoundException('Testimony not found');
    if (reaction === null) {
      await this.prisma.feedReaction.deleteMany({
        where: { memberId: member.id, testimonyId },
      });
      return;
    }
    const where = {
      memberId_testimonyId: { memberId: member.id, testimonyId },
    };
    const existing = await this.prisma.feedReaction.findUnique({
      where,
      select: { reaction: true },
    });
    await this.prisma.feedReaction.upsert({
      where,
      create: { memberId: member.id, testimonyId, reaction },
      update: { reaction },
    });
    if (existing?.reaction !== reaction && testimony.author.userId !== userId) {
      await this.notifications.reacted({
        recipientUserId: testimony.author.userId,
        actorMemberId: member.id,
        actorName: `${member.firstName} ${member.lastName}`.trim(),
        kind: 'TESTIMONY',
        id: testimonyId,
      });
    }
  }

  private emptyReactionCounts(): Record<FeedReactionType, number> {
    return { LIKE: 0, LOVE: 0, PRAY: 0, CELEBRATE: 0, LAUGH: 0 };
  }

  private async requireMember(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!member) throw new ForbiddenException('A member profile is required');
    return member;
  }

  async submit(userId: string, dto: SubmitTestimonyDto) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    return this.prisma.testimony.create({
      data: { ...dto, authorId: member.id },
      select: {
        id: true,
        content: true,
        anonymous: true,
        status: true,
        createdAt: true,
      },
    });
  }

  async publicList() {
    const items = await this.prisma.testimony.findMany({
      where: { status: 'APPROVED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        content: true,
        anonymous: true,
        createdAt: true,
        author: { select: { firstName: true, lastName: true } },
      },
    });
    return items.map(({ id, content, anonymous, createdAt, author }) => ({
      id,
      content,
      authorName: anonymous ? null : `${author.firstName} ${author.lastName}`,
      createdAt,
    }));
  }

  pending() {
    return this.prisma.testimony.findMany({
      where: { status: 'PENDING' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: moderationSelect,
    });
  }

  async review(id: string, status: 'APPROVED' | 'REJECTED') {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.testimony.updateMany({
        where: { id, status: 'PENDING' },
        data: { status },
      });
      if (!result.count) {
        const existing = await tx.testimony.findUnique({
          where: { id },
          select: { id: true },
        });
        if (!existing) throw new NotFoundException('Testimony not found');
        throw new ConflictException('Testimony has already been reviewed');
      }
      return tx.testimony.findUniqueOrThrow({
        where: { id },
        select: moderationSelect,
      });
    });
  }
}
