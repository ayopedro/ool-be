import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  email: string;
  isActive: boolean;
  emailVerified: boolean;
  tokenVersion: number;
  isSuperAdmin?: boolean;
  role: { name: string; scopes: { name: string }[] };
  permissionProfile?: { scopes: { name: string }[] } | null;
  member: { firstName: string; lastName: string } | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  refreshSession?: { id: string; tokenHash: string };
}

export interface RequestWithUser extends AuthenticatedRequest {
  user: AuthenticatedUser;
}

export interface RefreshRequest extends RequestWithUser {
  refreshSession: { id: string; tokenHash: string };
}

export const COUNSELLING_READ_SCOPE = 'counselling:read';
export const FEEDBACK_READ_SCOPE = 'feedback:read';

export function effectiveScopes(user: AuthenticatedUser): { name: string }[] {
  return user.role.name === 'admin' && user.permissionProfile
    ? user.permissionProfile.scopes
    : user.role.scopes.filter(
        (scope) =>
          scope.name !== COUNSELLING_READ_SCOPE &&
          scope.name !== FEEDBACK_READ_SCOPE,
      );
}

export function presentUser(user: AuthenticatedUser) {
  return {
    id: user.id,
    email: user.email,
    role: user.role.name,
    scopes: effectiveScopes(user).map((scope) => scope.name),
    profile: user.member,
  };
}
