import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import type { AuthenticatedUser } from './authenticated-request';
import { ScopesGuard } from './scopes.guard';

class Routes {
  @AdminScopes('member:read')
  adminRoute() {}

  @Scopes('member:read')
  scopedRoute() {}
}

function user(role: string, scopes: string[]): AuthenticatedUser {
  const named = scopes.map((name) => ({ name }));
  return {
    id: 'u',
    email: 'u@example.test',
    isActive: true,
    emailVerified: true,
    tokenVersion: 0,
    roles: [{ name: role, scopes: role === 'admin' ? [] : named }],
    permissionProfiles: role === 'admin' ? [{ scopes: named }] : [],
    member: null,
  };
}

function context(handler: () => void, requestUser: AuthenticatedUser) {
  return {
    getHandler: () => handler,
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => ({ user: requestUser }) }),
  } as unknown as ExecutionContext;
}

describe('ScopesGuard', () => {
  const guard = new ScopesGuard(new Reflector());
  const { adminRoute, scopedRoute } = Routes.prototype;

  it('requires the admin role on @AdminScopes routes even when the scope is held', () => {
    expect(() =>
      guard.canActivate(context(adminRoute, user('member', ['member:read']))),
    ).toThrow(ForbiddenException);
    expect(
      guard.canActivate(context(scopedRoute, user('member', ['member:read']))),
    ).toBe(true);
  });

  it('allows admins holding the scope or a scope that includes it', () => {
    expect(
      guard.canActivate(context(adminRoute, user('admin', ['member:read']))),
    ).toBe(true);
    expect(
      guard.canActivate(context(adminRoute, user('admin', ['member:manage']))),
    ).toBe(true);
    expect(() =>
      guard.canActivate(context(adminRoute, user('admin', ['member:edit']))),
    ).toThrow(ForbiddenException);
  });
});
