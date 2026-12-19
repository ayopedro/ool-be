import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { hasRole, hasScope, isAdminWith } from '../auth/authenticated-request';
import { PrismaService } from '../database/prisma.service';
import type { TeamPermission } from '../generated/prisma/enums';
import {
  allowedPermissions,
  TEAM_PERMISSIONS,
  type TeamKind,
} from './team-permissions';

type Person = { id: string; firstName: string; lastName: string };

/**
 * Leaders handing parts of their job to members of their department, group or house
 * fellowship: events, the rota, join requests and the wall.
 */
@Injectable()
export class TeamHelpersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Only the leader chooses who helps. For groups and house fellowships, so can an admin who
   * manages them; a department's helpers are the leader's alone.
   */
  private async requireLeader(
    kind: TeamKind,
    id: string,
    user: AuthenticatedUser,
  ) {
    const me = { userId: true } as const;
    if (kind === 'department') {
      const team = await this.prisma.department.findFirst({
        where: { id, archived: false },
        select: {
          leaderUserId: true,
          leader: { select: { member: { select: { userId: true } } } },
        },
      });
      if (!team) throw new NotFoundException('Department not found');
      if (
        team.leaderUserId === user.id ||
        team.leader?.member.userId === user.id
      )
        return;
    } else if (kind === 'group') {
      const team = await this.prisma.group.findFirst({
        where: { id, archivedAt: null },
        select: { leaderMember: { select: me } },
      });
      if (!team) throw new NotFoundException('Group not found');
      if (
        team.leaderMember?.userId === user.id ||
        (hasRole(user, 'admin') && hasScope(user, 'groups:members:write'))
      )
        return;
    } else {
      const team = await this.prisma.fellowship.findUnique({
        where: { id },
        select: { leader: { select: me } },
      });
      if (!team) throw new NotFoundException('Fellowship not found');
      if (
        team.leader?.userId === user.id ||
        isAdminWith(user, 'fellowships:manage')
      )
        return;
    }
    throw new ForbiddenException(
      'Only the leader can choose who helps with this',
    );
  }

  /** Everyone in the team, by name, with what they've been handed. The leader isn't listed. */
  async list(kind: TeamKind, id: string, user: AuthenticatedUser) {
    await this.requireLeader(kind, id, user);
    const select = {
      permissions: true,
      member: { select: { id: true, firstName: true, lastName: true } },
    };
    const [rows, leaderId] = await Promise.all([
      kind === 'department'
        ? this.prisma.departmentMembership.findMany({
            where: { departmentId: id },
            select,
          })
        : kind === 'group'
          ? this.prisma.groupMember.findMany({ where: { groupId: id }, select })
          : this.prisma.fellowshipMembership.findMany({
              where: { fellowshipId: id },
              select,
            }),
      this.leaderMemberId(kind, id),
    ]);
    return {
      available: TEAM_PERMISSIONS[kind],
      members: rows
        .filter(({ member }) => member.id !== leaderId)
        .map(({ member, permissions }) =>
          this.present(kind, member, permissions),
        )
        .sort(
          (a, b) =>
            a.firstName.localeCompare(b.firstName) ||
            a.lastName.localeCompare(b.lastName),
        ),
    };
  }

  /** Sets exactly what one member is handed. An empty list takes everything back. */
  async set(
    kind: TeamKind,
    id: string,
    memberId: string,
    wanted: TeamPermission[],
    user: AuthenticatedUser,
  ) {
    await this.requireLeader(kind, id, user);
    const unknown = wanted.filter(
      (item) => !TEAM_PERMISSIONS[kind].includes(item),
    );
    if (unknown.length)
      throw new BadRequestException(
        kind === 'fellowship'
          ? 'House fellowships have no events to hand out'
          : 'Unknown permission',
      );
    if ((await this.leaderMemberId(kind, id)) === memberId)
      throw new BadRequestException('The leader can already do everything');
    const permissions = allowedPermissions(kind, wanted);
    const data = { permissions };
    const updated =
      kind === 'department'
        ? await this.prisma.departmentMembership.updateMany({
            where: { departmentId: id, memberId },
            data,
          })
        : kind === 'group'
          ? await this.prisma.groupMember.updateMany({
              where: { groupId: id, memberId },
              data,
            })
          : await this.prisma.fellowshipMembership.updateMany({
              where: { fellowshipId: id, memberId },
              data,
            });
    if (!updated.count)
      throw new NotFoundException('They need to be a member first');
    return { memberId, permissions };
  }

  private async leaderMemberId(kind: TeamKind, id: string) {
    if (kind === 'department') {
      const team = await this.prisma.department.findUnique({
        where: { id },
        select: { leaderMemberId: true },
      });
      return team?.leaderMemberId ?? null;
    }
    const team =
      kind === 'group'
        ? await this.prisma.group.findUnique({
            where: { id },
            select: { leaderMemberId: true },
          })
        : await this.prisma.fellowship.findUnique({
            where: { id },
            select: { leaderMemberId: true },
          });
    return team?.leaderMemberId ?? null;
  }

  private present(kind: TeamKind, member: Person, stored: TeamPermission[]) {
    return {
      memberId: member.id,
      firstName: member.firstName,
      lastName: member.lastName,
      permissions: allowedPermissions(kind, stored),
    };
  }
}
