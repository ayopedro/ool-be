import type { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { TeamPermission } from '../generated/prisma/enums';

export type TeamKind = 'department' | 'group' | 'fellowship';

/** What a leader can hand out on each kind of team. House fellowships have no events. */
export const TEAM_PERMISSIONS: Record<TeamKind, TeamPermission[]> = {
  department: [
    TeamPermission.EVENTS,
    TeamPermission.ROTA,
    TeamPermission.REQUESTS,
    TeamPermission.WALL,
  ],
  group: [
    TeamPermission.EVENTS,
    TeamPermission.ROTA,
    TeamPermission.REQUESTS,
    TeamPermission.WALL,
  ],
  fellowship: [
    TeamPermission.ROTA,
    TeamPermission.REQUESTS,
    TeamPermission.WALL,
  ],
};

type Db = Pick<
  PrismaService | Prisma.TransactionClient,
  'departmentMembership' | 'groupMember' | 'fellowshipMembership'
>;

/**
 * What this user's leader has handed them on a team: nothing unless they're a member of it.
 * Leaders and admins don't need these; they can already do everything.
 */
export async function teamPermissions(
  db: Db,
  kind: TeamKind,
  teamId: string,
  userId: string,
): Promise<TeamPermission[]> {
  const member = { userId };
  const found =
    kind === 'department'
      ? await db.departmentMembership.findFirst({
          where: { departmentId: teamId, member },
          select: { permissions: true },
        })
      : kind === 'group'
        ? await db.groupMember.findFirst({
            where: { groupId: teamId, member },
            select: { permissions: true },
          })
        : await db.fellowshipMembership.findFirst({
            where: { fellowshipId: teamId, member },
            select: { permissions: true },
          });
  // Only what this kind of team allows, in case one was stored before it was taken away.
  return (found?.permissions ?? []).filter((item) =>
    TEAM_PERMISSIONS[kind].includes(item),
  );
}

/** Whether the leader has handed this user a permission on a team. */
export async function hasTeamPermission(
  db: Db,
  kind: TeamKind,
  teamId: string,
  userId: string,
  permission: TeamPermission,
) {
  return (await teamPermissions(db, kind, teamId, userId)).includes(permission);
}

/** Keeps only the permissions this kind of team allows, once each, in a fixed order. */
export function allowedPermissions(kind: TeamKind, wanted: TeamPermission[]) {
  return TEAM_PERMISSIONS[kind].filter((item) => wanted.includes(item));
}
