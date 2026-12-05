import { describe, expect, it } from 'vitest';
import {
  effectiveScopes,
  hasScope,
  presentUser,
  type AuthenticatedUser,
} from './authenticated-request';
import { TERMS_VERSION } from './terms';

const user: AuthenticatedUser = {
  id: 'bootstrap',
  email: 'bootstrap@example.test',
  isActive: true,
  emailVerified: true,
  tokenVersion: 0,
  isSuperAdmin: true,
  roles: [{ name: 'admin', scopes: [{ name: 'counselling:read' }] }],
  permissionProfiles: [],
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
      permissionProfiles: [{ scopes: [{ name: 'counselling:read' }] }],
    };
    expect(hasScope(authorized, 'counselling:read')).toBe(true);
    expect(presentUser(authorized).scopes).toContain('counselling:read');
    const member = { ...authorized, roles: [{ name: 'member', scopes: [] }] };
    expect(hasScope(member, 'future:scope')).toBe(false);
    expect(hasScope(member, 'counselling:read')).toBe(false);
    expect(presentUser(member).isSuperAdmin).toBe(false);
  });

  it('unions scopes from every permission profile assigned to an admin', () => {
    const admin: AuthenticatedUser = {
      ...user,
      isSuperAdmin: false,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfiles: [
        { scopes: [{ name: 'events:read' }, { name: 'groups:read' }] },
        { scopes: [{ name: 'groups:read' }, { name: 'members:read' }] },
      ],
    };
    expect(
      effectiveScopes(admin)
        .map(({ name }) => name)
        .sort(),
    ).toEqual(['events:read', 'groups:read', 'members:read']);
  });
});

describe('terms of use', () => {
  it('is accepted only for the current version', () => {
    expect(presentUser(user).termsAccepted).toBe(false);
    expect(
      presentUser({ ...user, termsVersion: TERMS_VERSION }).termsAccepted,
    ).toBe(true);
    expect(
      presentUser({ ...user, termsVersion: '2000-01-01' }).termsAccepted,
    ).toBe(false);
  });
});
