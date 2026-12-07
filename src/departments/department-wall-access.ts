export type DepartmentWallAccess = {
  /** Whether they belong to it (managers can use the wall without joining). */
  isMember: boolean;
  canView: boolean;
  canPost: boolean;
  canModerate: boolean;
};

/**
 * Department walls are private to the department. Members and the leader can read and post;
 * admins who can view every department can read; the leader and department editors can post
 * and remove posts without joining.
 */
export function departmentWallAccess(input: {
  isMember: boolean;
  isLeader: boolean;
  canViewAll: boolean;
  canEdit: boolean;
}): DepartmentWallAccess {
  // People who manage it (the leader, and admins who edit departments or group members) can
  // post and moderate without joining.
  const canPost = input.isMember || input.isLeader || input.canEdit;
  return {
    isMember: input.isMember,
    canView: canPost || input.canViewAll,
    canPost,
    canModerate: input.isLeader || input.canEdit,
  };
}
