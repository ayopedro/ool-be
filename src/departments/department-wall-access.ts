import { TeamPermission } from '../generated/prisma/enums';

export type DepartmentWallAccess = {
  /** Whether they belong to it (managers can use the wall without joining). */
  isMember: boolean;
  /** Whether they lead it. Only the leader chooses a department's helpers. */
  isLeader: boolean;
  canView: boolean;
  canPost: boolean;
  canModerate: boolean;
  /** The leader, or an admin who edits it: they can do everything. */
  canManage: boolean;
  /** What the leader has handed them on this team. */
  permissions: TeamPermission[];
};

/**
 * Department walls are private to the department. Members and the leader can read and post;
 * admins who can view every department can read; the leader and department editors can post
 * and remove posts without joining, as can members the leader has handed the wall to.
 */
export function departmentWallAccess(input: {
  isMember: boolean;
  isLeader: boolean;
  canViewAll: boolean;
  canEdit: boolean;
  permissions?: TeamPermission[];
}): DepartmentWallAccess {
  // People who manage it (the leader, and admins who edit departments or group members) can
  // post and moderate without joining.
  const canManage = input.isLeader || input.canEdit;
  const permissions = input.isMember ? (input.permissions ?? []) : [];
  const canPost = input.isMember || canManage;
  return {
    isMember: input.isMember,
    isLeader: input.isLeader,
    canView: canPost || input.canViewAll,
    canPost,
    canModerate: canManage || permissions.includes(TeamPermission.WALL),
    canManage,
    permissions,
  };
}
