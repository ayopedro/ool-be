import {
  hasRole,
  hasScope,
  type AuthenticatedUser,
} from '../auth/authenticated-request';
import type { Prisma } from '../generated/prisma/client';

export function canManagePrivateGroups(user?: AuthenticatedUser): boolean {
  return Boolean(
    user &&
    hasRole(user, 'admin') &&
    [
      'groups:write',
      'groups:delete',
      'groups:members:read',
      'groups:members:write',
    ].some((scope) => hasScope(user, scope)),
  );
}

export function visibleGroups(
  user?: AuthenticatedUser,
): Prisma.GroupWhereInput {
  if (canManagePrivateGroups(user)) return {};
  return {
    OR: [
      { isPrivate: false },
      ...(user
        ? [
            { members: { some: { member: { userId: user.id } } } },
            { leaderMember: { userId: user.id } },
          ]
        : []),
    ],
  };
}
