import type { Request } from 'express';
import { expandScopes, scopesGranting } from './scope-catalog';
import { TERMS_VERSION } from './terms';

export interface AuthenticatedUser {
  id: string;
  email: string;
  isActive: boolean;
  emailVerified: boolean;
  tokenVersion: number;
  /** The terms version they last agreed to, if any. */
  termsVersion?: string | null;
  isSuperAdmin?: boolean;
  availableScopes?: { name: string }[];
  roles: { name: string; scopes: { name: string }[] }[];
  permissionProfiles?: { scopes: { name: string }[] }[];
  member: {
    id?: string;
    firstName: string;
    lastName: string;
    photoUrl?: string | null;
    /** When they finished (or skipped) the welcome step; null until then. */
    onboardedAt?: Date | null;
    /** Their chosen title, and whether to address them by it (in greetings, say). */
    title?: string | null;
    addressByTitle?: boolean;
  } | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  refreshSession?: { id: string; tokenHash: string };
  /** Name of what was acted on, for handlers whose response no longer has it. */
  auditTarget?: string;
  auditPrivateGroup?: boolean;
}

export interface RequestWithUser extends AuthenticatedRequest {
  user: AuthenticatedUser;
}

export interface RefreshRequest extends RequestWithUser {
  refreshSession: { id: string; tokenHash: string };
}

export const COUNSELLING_READ_SCOPE = 'counselling:read';
export const FEEDBACK_READ_SCOPE = 'feedback:read';

export function hasRole(
  user: { roles: { name: string }[] },
  name: string,
): boolean {
  return user.roles.some((role) => role.name === name);
}

/** Role names with admin first so the legacy single `role` field stays stable. */
export function roleNames(user: { roles: { name: string }[] }): string[] {
  return user.roles
    .map((role) => role.name)
    .sort((a, b) =>
      a === b ? 0 : a === 'admin' ? -1 : b === 'admin' ? 1 : a.localeCompare(b),
    );
}

export function effectiveScopes(user: AuthenticatedUser): { name: string }[] {
  if (user.isSuperAdmin && hasRole(user, 'admin')) {
    const scopes = [...(user.availableScopes ?? [])];
    if (!scopes.some((scope) => scope.name === COUNSELLING_READ_SCOPE)) {
      scopes.push({ name: COUNSELLING_READ_SCOPE });
    }
    return scopes;
  }
  if (hasRole(user, 'admin') && user.permissionProfiles?.length) {
    const scopes = new Map<string, { name: string }>();
    for (const profile of user.permissionProfiles)
      for (const scope of profile.scopes) scopes.set(scope.name, scope);
    return [...scopes.values()];
  }
  const union = new Map<string, { name: string }>();
  for (const role of user.roles) {
    for (const scope of role.scopes) {
      if (
        scope.name !== COUNSELLING_READ_SCOPE &&
        scope.name !== FEEDBACK_READ_SCOPE
      )
        union.set(scope.name, scope);
    }
  }
  return [...union.values()];
}

export function hasScope(user: AuthenticatedUser, name: string): boolean {
  if (user.isSuperAdmin && hasRole(user, 'admin')) return true;
  const accepted = new Set([name, ...scopesGranting(name)]);
  return effectiveScopes(user).some((scope) => accepted.has(scope.name));
}

/** True for an admin holding `name`: the same rule as `@AdminScopes(name)`. */
export function isAdminWith(user: AuthenticatedUser, name: string): boolean {
  return hasRole(user, 'admin') && hasScope(user, name);
}

export function presentUser(user: AuthenticatedUser) {
  return {
    id: user.id,
    email: user.email,
    role: roleNames(user)[0],
    roles: roleNames(user),
    isSuperAdmin: user.isSuperAdmin === true && hasRole(user, 'admin'),
    scopes: expandScopes(effectiveScopes(user).map((scope) => scope.name)),
    profile: user.member,
    /** False until they agree to the current terms of use. */
    termsAccepted: user.termsVersion === TERMS_VERSION,
  };
}
