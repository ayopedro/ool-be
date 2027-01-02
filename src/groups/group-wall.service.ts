import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  hasScope,
  type AuthenticatedUser,
  hasRole,
} from '../auth/authenticated-request';
import { NotificationsService } from '../notifications/notifications.service';
import { departmentWallAccess } from '../departments/department-wall-access';
import { TeamPermission } from '../generated/prisma/enums';
import {
  WallService,
  type WallAccess,
  type WallPost,
  type WallTable,
} from '../walls/wall.service';

type GroupWallAccess = WallAccess & { groupId: string };

/** The wall on a group page. See WallService for posting and replies. */
@Injectable()
export class GroupWallService extends WallService<GroupWallAccess> {
  protected readonly ownerColumn = 'groupId';
  protected readonly reactionColumn = 'groupPostId';
  protected readonly postDenied = 'Join this group to post on its wall';

  constructor(
    prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {
    super(prisma);
  }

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
          select: { memberId: true, permissions: true },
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
      permissions: group.members[0]?.permissions,
    });
    // An information-only group has no members, so no wall, calendar or rota for anyone.
    if (group.access === 'information-only')
      return {
        groupId: group.id,
        ...access,
        canView: false,
        canPost: false,
        canModerate: false,
        isOpen: false,
      };
    // Leaders and group admins don't need to join; others join an open group to post.
    const hasMemberAccess = access.isMember || isLeader || canEdit;
    return {
      groupId: group.id,
      ...access,
      isMember: hasMemberAccess,
      // Open or closed, a group's wall, calendar and rota are for its members, the leader and
      // group admins. Joining an open group is instant.
      canView: access.canView,
      isOpen: !group.isPrivate && group.access === 'open',
    };
  }

  /**
   * Group events: members and group admins can see them; the leader, members they've handed
   * events to, group admins and event admins manage them.
   */
  async eventAccess(user: AuthenticatedUser, idOrSlug: string) {
    const access = await this.access(user, idOrSlug);
    if (!access.canView)
      throw new ForbiddenException('Join this group to see its events');
    const canManage =
      access.canManage ||
      access.permissions.includes(TeamPermission.EVENTS) ||
      (hasRole(user, 'admin') && hasScope(user, 'events:write'));
    return { groupId: access.groupId, canManage };
  }

  protected ownerId(access: GroupWallAccess) {
    return access.groupId;
  }

  protected table(db: PrismaService | Prisma.TransactionClient) {
    return db.groupPost as unknown as WallTable;
  }

  protected notify(tx: Prisma.TransactionClient, post: WallPost) {
    return this.notifications.groupPost(
      tx,
      post as WallPost & { groupId: string; authorId: string },
    );
  }

  protected viewDenied() {
    return new ForbiddenException('Join this group to see its wall');
  }
}
