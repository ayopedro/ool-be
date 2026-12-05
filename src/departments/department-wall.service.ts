import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  hasScope,
  type AuthenticatedUser,
  hasRole,
} from '../auth/authenticated-request';
import { NotificationsService } from '../notifications/notifications.service';
import {
  decodeWallCursor,
  departmentWallAccess,
  encodeWallCursor,
} from './department-wall-access';
import { notBlockedBy } from '../safety/blocks';

const REPLY_PREVIEW_LIMIT = 3;
const author = {
  select: {
    id: true,
    userId: true,
    firstName: true,
    lastName: true,
    photoUrl: true,
  },
} as const;
type PostRecord = Prisma.DepartmentPostGetPayload<{
  include: { author: typeof author };
}>;

@Injectable()
export class DepartmentWallService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Wall access for a department addressed by id or slug. */
  async access(user: AuthenticatedUser, idOrSlug: string) {
    const department = await this.prisma.department.findFirst({
      where: { archived: false, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
      select: {
        id: true,
        leaderUserId: true,
        leader: { select: { member: { select: { userId: true } } } },
        memberships: {
          where: { member: { userId: user.id } },
          select: { memberId: true },
          take: 1,
        },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    const access = departmentWallAccess({
      isMember: department.memberships.length > 0,
      isLeader:
        department.leaderUserId === user.id ||
        department.leader?.member.userId === user.id,
      canViewAll: hasScope(user, 'departments:view'),
      canEdit: hasRole(user, 'admin') && hasScope(user, 'departments:edit'),
    });
    return { departmentId: department.id, ...access };
  }

  private async requireView(user: AuthenticatedUser, idOrSlug: string) {
    const access = await this.access(user, idOrSlug);
    if (!access.canView) throw new NotFoundException('Department not found');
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

  private present(
    post: PostRecord,
    viewerUserId: string,
    canModerate: boolean,
  ) {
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
  ): Prisma.DepartmentPostWhereInput {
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
    const roots = await this.prisma.departmentPost.findMany({
      where: {
        departmentId: access.departmentId,
        parentId: null,
        author: notBlockedBy(user.id),
        ...this.cursorWhere(cursor, 'older'),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { author },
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
    await this.root(access.departmentId, postId);
    const page = await this.replyPage(user, access, postId, cursor, 20);
    return { items: page.items, nextCursor: page.nextCursor };
  }

  private async replyPage(
    user: AuthenticatedUser,
    access: { departmentId: string; canModerate: boolean },
    postId: string,
    cursor: string | undefined,
    limit: number,
  ) {
    const where = {
      departmentId: access.departmentId,
      parentId: postId,
      author: notBlockedBy(user.id),
    };
    const [records, total] = await Promise.all([
      this.prisma.departmentPost.findMany({
        where: { ...where, ...this.cursorWhere(cursor, 'newer') },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
        include: { author },
      }),
      cursor ? Promise.resolve(0) : this.prisma.departmentPost.count({ where }),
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

  private async root(departmentId: string, postId: string) {
    const post = await this.prisma.departmentPost.findFirst({
      where: { id: postId, departmentId, parentId: null },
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
    if (!access.canPost)
      throw new ForbiddenException('Only members of this department can post');
    if (parentId) await this.root(access.departmentId, parentId);
    const authorId = await this.authorMemberId(user.id);
    const post = await this.prisma.$transaction(async (tx) => {
      const created = await tx.departmentPost.create({
        data: {
          departmentId: access.departmentId,
          authorId,
          content,
          parentId: parentId ?? null,
        },
        include: { author },
      });
      await this.notifications.departmentPost(tx, created);
      return created;
    });
    return this.present(post, user.id, access.canModerate);
  }

  /** The author, the department leader or an admin with departments:edit can delete. Replies go with it. */
  async deletePost(user: AuthenticatedUser, idOrSlug: string, postId: string) {
    const access = await this.requireView(user, idOrSlug);
    const post = await this.prisma.departmentPost.findFirst({
      where: { id: postId, departmentId: access.departmentId },
      select: { author: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException('Wall post not found');
    if (!access.canModerate && post.author.userId !== user.id)
      throw new ForbiddenException();
    await this.prisma.departmentPost.delete({ where: { id: postId } });
  }
}
