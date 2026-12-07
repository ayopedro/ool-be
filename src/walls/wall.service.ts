import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import {
  decodeWallCursor,
  encodeWallCursor,
} from '../departments/department-wall-access';
import type { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { notBlockedBy } from '../safety/blocks';

const REPLY_PREVIEW_LIMIT = 3;
const REPLY_PAGE_LIMIT = 20;

export const wallAuthor = {
  select: {
    id: true,
    userId: true,
    firstName: true,
    lastName: true,
    photoUrl: true,
  },
} as const;

/** A post or reply on a group or department wall, with its author. */
export type WallPost = {
  id: string;
  parentId: string | null;
  content: string;
  createdAt: Date;
  author: {
    id: string;
    userId: string;
    firstName: string;
    lastName: string;
    photoUrl: string | null;
  };
};

/** What someone can do on a wall. */
export type WallAccess = {
  canView: boolean;
  canPost: boolean;
  canModerate: boolean;
};

type Db = PrismaService | Prisma.TransactionClient;
type Where = Record<string, unknown>;

/** The few queries a wall makes on its posts table (group posts or department posts). */
export interface WallTable {
  findMany(args: {
    where: Where;
    orderBy: Where[];
    take: number;
    include: { author: typeof wallAuthor };
  }): Promise<WallPost[]>;
  count(args: { where: Where }): Promise<number>;
  findFirst(args: {
    where: Where;
    select: Where;
  }): Promise<{ author: { userId: string } } | null>;
  create(args: {
    data: Where;
    include: { author: typeof wallAuthor };
  }): Promise<WallPost>;
  delete(args: { where: { id: string } }): Promise<unknown>;
}

/**
 * A members' wall: posts with threaded replies, newest first, for a group or a department.
 * Each kind of wall says who can see, post and moderate; the rest is the same.
 */
export abstract class WallService<A extends WallAccess> {
  protected constructor(protected readonly prisma: PrismaService) {}

  /** Who can do what on the wall addressed by id or slug. */
  abstract access(user: AuthenticatedUser, idOrSlug: string): Promise<A>;
  /** The posts table, inside or outside a transaction. */
  protected abstract table(db: Db): WallTable;
  /** The column linking a post to its wall, such as `groupId`. */
  protected abstract readonly ownerColumn: string;
  /** The wall's id from its access. */
  protected abstract ownerId(access: A): string;
  /** Tells the people who should know about a new post. */
  protected abstract notify(
    tx: Prisma.TransactionClient,
    post: WallPost,
  ): Promise<void>;
  /** The error for someone who can't see the wall. */
  protected abstract viewDenied(): Error;
  /** The message for someone who can see but not post. */
  protected abstract readonly postDenied: string;

  private owner(access: A) {
    return { [this.ownerColumn]: this.ownerId(access) };
  }

  protected async requireView(user: AuthenticatedUser, idOrSlug: string) {
    const access = await this.access(user, idOrSlug);
    if (!access.canView) throw this.viewDenied();
    return access;
  }

  private async authorMemberId(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) throw new ForbiddenException('A member profile is required');
    return member.id;
  }

  private present(post: WallPost, viewerUserId: string, canModerate: boolean) {
    return {
      id: post.id,
      parentId: post.parentId,
      content: post.content,
      createdAt: post.createdAt,
      author: {
        id: post.author.id,
        name: `${post.author.firstName} ${post.author.lastName}`.trim(),
        photoUrl: post.author.photoUrl,
      },
      isOwner: post.author.userId === viewerUserId,
      canDelete: canModerate || post.author.userId === viewerUserId,
    };
  }

  private cursorWhere(
    token: string | undefined,
    direction: 'older' | 'newer',
  ): Where {
    if (!token) return {};
    const cursor = decodeWallCursor(token);
    if (!cursor) throw new BadRequestException('Invalid cursor');
    const op = direction === 'older' ? 'lt' : 'gt';
    return {
      OR: [
        { createdAt: { [op]: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { [op]: cursor.id } },
      ],
    };
  }

  async posts(
    user: AuthenticatedUser,
    idOrSlug: string,
    cursor?: string,
    limit = 10,
  ) {
    const access = await this.requireView(user, idOrSlug);
    const roots = await this.table(this.prisma).findMany({
      where: {
        ...this.owner(access),
        parentId: null,
        author: notBlockedBy(user.id),
        ...this.cursorWhere(cursor, 'older'),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { author: wallAuthor },
    });
    const page = roots.slice(0, limit);
    const replies = await Promise.all(
      page.map((post) =>
        this.replyPage(user, access, post.id, undefined, REPLY_PREVIEW_LIMIT),
      ),
    );
    const last = page.at(-1);
    return {
      access: { canPost: access.canPost, canModerate: access.canModerate },
      items: page.map((post, index) => ({
        ...this.present(post, user.id, access.canModerate),
        replies: replies[index].items,
        repliesNextCursor: replies[index].nextCursor,
        replyCount: replies[index].total,
      })),
      nextCursor: roots.length > limit && last ? encodeWallCursor(last) : null,
    };
  }

  async replies(
    user: AuthenticatedUser,
    idOrSlug: string,
    postId: string,
    cursor?: string,
  ) {
    const access = await this.requireView(user, idOrSlug);
    await this.root(access, postId);
    const page = await this.replyPage(
      user,
      access,
      postId,
      cursor,
      REPLY_PAGE_LIMIT,
    );
    return { items: page.items, nextCursor: page.nextCursor };
  }

  private async replyPage(
    user: AuthenticatedUser,
    access: A,
    postId: string,
    cursor: string | undefined,
    limit: number,
  ) {
    const table = this.table(this.prisma);
    const where = {
      ...this.owner(access),
      parentId: postId,
      author: notBlockedBy(user.id),
    };
    const [records, total] = await Promise.all([
      table.findMany({
        where: { ...where, ...this.cursorWhere(cursor, 'newer') },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
        include: { author: wallAuthor },
      }),
      cursor ? Promise.resolve(0) : table.count({ where }),
    ]);
    const page = records.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((reply) =>
        this.present(reply, user.id, access.canModerate),
      ),
      nextCursor:
        records.length > limit && last ? encodeWallCursor(last) : null,
      total,
    };
  }

  /** A top-level post on this wall, or 404. */
  private async root(access: A, postId: string) {
    const post = await this.table(this.prisma).findFirst({
      where: { id: postId, ...this.owner(access), parentId: null },
      select: { id: true, author: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException('Wall post not found');
    return post;
  }

  async createPost(
    user: AuthenticatedUser,
    idOrSlug: string,
    content: string,
    parentId?: string,
  ) {
    const access = await this.requireView(user, idOrSlug);
    if (!access.canPost) throw new ForbiddenException(this.postDenied);
    if (parentId) await this.root(access, parentId);
    const authorId = await this.authorMemberId(user.id);
    const post = await this.prisma.$transaction(async (tx) => {
      const created = await this.table(tx).create({
        data: {
          ...this.owner(access),
          authorId,
          content,
          parentId: parentId ?? null,
        },
        include: { author: wallAuthor },
      });
      await this.notify(tx, created);
      return created;
    });
    return this.present(post, user.id, access.canModerate);
  }

  /** The author or a moderator can delete a post. Replies go with it. */
  async deletePost(user: AuthenticatedUser, idOrSlug: string, postId: string) {
    const access = await this.requireView(user, idOrSlug);
    const table = this.table(this.prisma);
    const post = await table.findFirst({
      where: { id: postId, ...this.owner(access) },
      select: { author: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException('Wall post not found');
    if (!access.canModerate && post.author.userId !== user.id)
      throw new ForbiddenException();
    await table.delete({ where: { id: postId } });
  }
}
