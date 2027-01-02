import { scopesGranting } from './scope-catalog';
import type { NotificationType, Prisma } from '../generated/prisma/client';

/** Accounts in use: active, email verified and not suspended. */
export const ACTIVE_USER = {
  isActive: true,
  isSuspended: false,
  emailVerified: true,
} as const satisfies Prisma.UserWhereInput;

/** Accounts in use that haven't turned off notifications, or ones of this type. */
export function notifiable(type: NotificationType) {
  return {
    ...ACTIVE_USER,
    notificationsPaused: false,
    notificationTypeMutes: { none: { type } },
  } satisfies Prisma.UserWhereInput;
}

/**
 * Active admins who hold `scope`, by the same rule as `hasScope`: super admins, admins whose
 * permission profiles grant it, and admins without a profile whose roles grant it.
 */
export function adminsWithScope(scope: string) {
  const granting = { name: { in: [scope, ...scopesGranting(scope)] } };
  return {
    isActive: true,
    isSuspended: false,
    roles: { some: { name: 'admin' } },
    OR: [
      { isSuperAdmin: true },
      { permissionProfiles: { some: { scopes: { some: granting } } } },
      {
        permissionProfiles: { none: {} },
        roles: { some: { scopes: { some: granting } } },
      },
    ],
  } satisfies Prisma.UserWhereInput;
}
