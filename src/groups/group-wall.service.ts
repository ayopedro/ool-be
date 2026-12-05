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
} from '../departments/department-wall-access';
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
type PostRecord = Prisma.GroupPostGetPayload<{
  include: { author: typeof author };
}>;

@Injectable()
export class GroupWallService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Wall access for a group addressed by id or slug. Members see and post; admins who can read
   * group members can look in; admins who manage group members can remove posts.
   */
  async access(user: AuthenticatedUser, idOrSlug: string) {
    const group = await this.prisma.group.findFirst({
      where: { archivedAt: null, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
      select: {
        id: true,
        access: true,
        isPrivate: true,
        leaderMember: { select: { userId: true } },
        members: {
          where: { member: { userId: user.id } },
          select: { memberId: true },
          take: 1,
        },
      },
    });
    if (!group) throw new NotFoundException('Group not found');
    const isAdmin = hasRole(user, 'admin');
    const isLeader = group.leaderMember?.userId === user.id;
    const canEdit = isAdmin && hasScope(user, 'groups:members:write');
    if (
      group.isPrivate &&
      !group.members.length &&
      !isLeader &&
      !(isAdmin && (hasScope(user, 'groups:members:read') || canEdit))
    )
      throw new NotFoundException('Group not found');
    const access = departmentWallAccess({
      isMember: group.members.length > 0,
      isLeader,
      canViewAll: isAdmin && hasScope(user, 'groups:members:read'),
      canEdit,
    });
    // Leaders and group admins don't need to join; others join an open group to post.
    const hasMemberAccess = access.isMember || isLeader || canEdit;
    return {
      groupId: group.id,
      ...access,
      isMember: hasMemberAccess,
      // Closed groups keep their wall for members, the leader and admins.
      canView: access.canView || (!group.isPrivate && group.access === 'open'),
      isOpen: !group.isPrivate && group.access === 'open',
    };
  }

  /** Group events: members and group admins can see them; group admins and event admins manage them. */
  async eventAccess(user: AuthenticatedUser, idOrSlug: string) {
    const access = await this.access(user, idOrSlug);
    if (!access.canView)
      throw new ForbiddenException('Join this group to see its events');
    const canManage =
      access.canModerate ||
      (hasRole(user, 'admin') && hasScope(user, 'events:write'));
    return { groupId: access.groupId, canManage };
  }

  private async requireView(user: AuthenticatedUser, idOrSlug: string) {
    const access = await this.access(user, idOrSlug);
    if (!access.canView)
      throw new ForbiddenException('Join this group to see its wall');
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
  ): Prisma.GroupPostWhereInput {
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
    const roots = await this.prisma.groupPost.findMany({
      where: {
        groupId: access.groupId,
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
    await this.root(access.groupId, postId);
    const page = await this.replyPage(user, access, postId, cursor, 20);
    return { items: page.items, nextCursor: page.nextCursor };
  }

  private async replyPage(
    user: AuthenticatedUser,
    access: { groupId: string; canModerate: boolean },
    postId: string,
    cursor: string | undefined,
    limit: number,
  ) {
    const where = {
      groupId: access.groupId,
      parentId: postId,
      author: notBlockedBy(user.id),
    };
    const [records, total] = await Promise.all([
      this.prisma.groupPost.findMany({
        where: { ...where, ...this.cursorWhere(cursor, 'newer') },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
        include: { author },
      }),
      cursor ? Promise.resolve(0) : this.prisma.groupPost.count({ where }),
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

  private async root(groupId: string, postId: string) {
    const post = await this.prisma.groupPost.findFirst({
      where: { id: postId, groupId, parentId: null },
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
      throw new ForbiddenException('Join this group to post on its wall');
    if (parentId) await this.root(access.groupId, parentId);
    const authorId = await this.authorMemberId(user.id);
    const post = await this.prisma.$transaction(async (tx) => {
      const created = await tx.groupPost.create({
        data: {
          groupId: access.groupId,
          authorId,
          content,
          parentId: parentId ?? null,
        },
        include: { author },
      });
      await this.notifications.groupPost(tx, created);
      return created;
    });
    return this.present(post, user.id, access.canModerate);
  }

  /** The author or an admin who manages group members can delete. Replies go with it. */
  async deletePost(user: AuthenticatedUser, idOrSlug: string, postId: string) {
    const access = await this.requireView(user, idOrSlug);
    const post = await this.prisma.groupPost.findFirst({
      where: { id: postId, groupId: access.groupId },
      select: { author: { select: { userId: true } } },
    });
    if (!post) throw new NotFoundException('Wall post not found');
    if (!access.canModerate && post.author.userId !== user.id)
      throw new ForbiddenException();
    await this.prisma.groupPost.delete({ where: { id: postId } });
  }
}
