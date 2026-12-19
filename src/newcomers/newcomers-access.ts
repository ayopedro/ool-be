import type { Prisma } from '../generated/prisma/client';
import { ACTIVE_USER, adminsWithScope } from '../auth/active-user';

export const NEWCOMERS_SCOPE = 'newcomers:manage';
export const DEFAULT_FOLLOW_UP_DEPARTMENT_SLUG = 'follow-up';

export type NewcomersAccess = { canView: boolean };

/**
 * New members are followed up by the Follow-Up department, as prayer requests go to the
 * Intercessors: its members and leader see the list, alongside admins given "Follow up new members".
 */
export function newcomersAccess(input: {
  isAdminWithScope: boolean;
  isDepartmentMember: boolean;
  isDepartmentLeader: boolean;
}): NewcomersAccess {
  return {
    canView:
      input.isAdminWithScope ||
      input.isDepartmentMember ||
      input.isDepartmentLeader,
  };
}

export function followUpDepartmentSlug(env: NodeJS.ProcessEnv = process.env) {
  return (
    env.FOLLOW_UP_DEPARTMENT_SLUG?.trim() || DEFAULT_FOLLOW_UP_DEPARTMENT_SLUG
  );
}

/** Everyone who follows up new members: admins with the scope, and the Follow-Up department. */
export function followUpTeam(slug = followUpDepartmentSlug()) {
  const department = { slug, archived: false };
  return {
    OR: [
      adminsWithScope(NEWCOMERS_SCOPE),
      {
        ...ACTIVE_USER,
        OR: [
          { member: { departments: { some: { department } } } },
          { ledDepartments: { some: department } },
          {
            member: {
              departments: { some: { ledDepartments: { some: department } } },
            },
          },
        ],
      },
    ],
  } satisfies Prisma.UserWhereInput;
}
