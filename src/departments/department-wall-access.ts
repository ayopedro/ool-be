export type DepartmentWallAccess = {
  canView: boolean;
  canPost: boolean;
  canModerate: boolean;
};

/**
 * Department walls are private to the department. Members and the leader can read and post;
 * admins who can view every department can read; the leader and department editors can remove posts.
 */
export function departmentWallAccess(input: {
  isMember: boolean;
  isLeader: boolean;
  canViewAll: boolean;
  canEdit: boolean;
}): DepartmentWallAccess {
  const canPost = input.isMember || input.isLeader;
  return {
    canView: canPost || input.canViewAll,
    canPost,
    canModerate: input.isLeader || input.canEdit,
  };
}

export function encodeWallCursor(cursor: { createdAt: Date; id: string }) {
  return Buffer.from(
    JSON.stringify({
      createdAt: cursor.createdAt.toISOString(),
      id: cursor.id,
    }),
  ).toString('base64url');
}

export function decodeWallCursor(token: string) {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(token, 'base64url').toString('utf8'),
    );
    if (
      value &&
      typeof value === 'object' &&
      'createdAt' in value &&
      typeof value.createdAt === 'string' &&
      'id' in value &&
      typeof value.id === 'string'
    ) {
      const createdAt = new Date(value.createdAt);
      if (!Number.isNaN(createdAt.getTime()))
        return { createdAt, id: value.id };
    }
  } catch {
    // fall through
  }
  return null;
}
