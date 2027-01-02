import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  hasScope,
  type AuthenticatedUser,
  hasRole,
} from '../auth/authenticated-request';
import { NotificationsService } from '../notifications/notifications.service';
import { departmentWallAccess } from './department-wall-access';
import {
  WallService,
  type WallAccess,
  type WallPost,
  type WallTable,
} from '../walls/wall.service';
import { departmentLeaderSelect, leadsDepartment } from './department-leader';

type DepartmentWallAccess = WallAccess & { departmentId: string };

/** The wall on a department page. See WallService for posting and replies. */
@Injectable()
export class DepartmentWallService extends WallService<DepartmentWallAccess> {
  protected readonly ownerColumn = 'departmentId';
  protected readonly reactionColumn = 'departmentPostId';
  protected readonly postDenied = 'Only members of this department can post';

  constructor(
    prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {
    super(prisma);
  }

  /** Wall access for a department addressed by id or slug. */
  async access(user: AuthenticatedUser, idOrSlug: string) {
    const department = await this.prisma.department.findFirst({
      where: { archived: false, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
      select: {
        id: true,
        ...departmentLeaderSelect,
        memberships: {
          where: { member: { userId: user.id } },
          select: { memberId: true, permissions: true },
          take: 1,
        },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    const access = departmentWallAccess({
      isMember: department.memberships.length > 0,
      isLeader: leadsDepartment(department, user.id),
      canViewAll: hasScope(user, 'departments:view'),
      canEdit: hasRole(user, 'admin') && hasScope(user, 'departments:edit'),
      permissions: department.memberships[0]?.permissions,
    });
    return { departmentId: department.id, ...access };
  }

  protected ownerId(access: DepartmentWallAccess) {
    return access.departmentId;
  }

  protected table(db: PrismaService | Prisma.TransactionClient) {
    return db.departmentPost as unknown as WallTable;
  }

  protected notify(tx: Prisma.TransactionClient, post: WallPost) {
    return this.notifications.departmentPost(
      tx,
      post as WallPost & { departmentId: string; authorId: string },
    );
  }

  protected viewDenied() {
    return new NotFoundException('Department not found');
  }
}
