import type { Prisma } from '../generated/prisma/client';

/**
 * What every signed-in request and new session needs to know about the
 * account: whether it may sign in, what it may do, and who the member is.
 */
export const SESSION_USER_SELECT = {
  id: true,
  email: true,
  isActive: true,
  emailVerified: true,
  isSuspended: true,
  tokenVersion: true,
  termsVersion: true,
  isSuperAdmin: true,
  roles: { select: { name: true, scopes: { select: { name: true } } } },
  permissionProfiles: { select: { scopes: { select: { name: true } } } },
  member: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      photoUrl: true,
      onboardedAt: true,
      title: true,
      addressByTitle: true,
    },
  },
} as const satisfies Prisma.UserSelect;
