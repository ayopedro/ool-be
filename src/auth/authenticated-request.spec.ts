import { describe, expect, it } from 'vitest';
import {
  effectiveScopes,
  hasScope,
  presentUser,
  type AuthenticatedUser,
} from './authenticated-request';

const user: AuthenticatedUser = {
  id: 'bootstrap',
  email: 'bootstrap@example.test',
  isActive: true,
  emailVerified: true,
  tokenVersion: 0,
  isSuperAdmin: true,
  roles: [{ name: 'admin', scopes: [{ name: 'counselling:read' }] }],
  permissionProfile: null,
  availableScopes: [{ name: 'events:write' }, { name: 'counselling:read' }],
  member: null,
};

describe('super admin permissions', () => {
  it('grants all scopes including counselling and scopes not yet registered', () => {
    expect(hasScope(user, 'events:write')).toBe(true);
    expect(hasScope(user, 'future:scope')).toBe(true);
    expect(hasScope(user, 'counselling:read')).toBe(true);
    expect(effectiveScopes(user)).toEqual([
      { name: 'events:write' },
      { name: 'counselling:read' },
    ]);
    expect(presentUser(user)).toMatchObject({
      isSuperAdmin: true,
      scopes: ['events:write', 'counselling:read'],
    });
    expect(effectiveScopes({ ...user, availableScopes: [] })).toContainEqual({
      name: 'counselling:read',
    });
  });

  it('requires an admin role for super privileges', () => {
    const authorized = {
      ...user,
      permissionProfile: { scopes: [{ name: 'counselling:read' }] },
    };
    expect(hasScope(authorized, 'counselling:read')).toBe(true);
    expect(presentUser(authorized).scopes).toContain('counselling:read');
    const member = { ...authorized, roles: [{ name: 'member', scopes: [] }] };
    expect(hasScope(member, 'future:scope')).toBe(false);
    expect(hasScope(member, 'counselling:read')).toBe(false);
    expect(presentUser(member).isSuperAdmin).toBe(false);
  });
});
