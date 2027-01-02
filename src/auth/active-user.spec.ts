import { describe, expect, it } from 'vitest';
import { ACTIVE_USER, adminsWithScope, notifiable } from './active-user';
import { scopesGranting } from './scope-catalog';

describe('active user filters', () => {
  it('leaves out people who turned notifications off, or this type', () => {
    expect(notifiable('GROUP_POST')).toEqual({
      ...ACTIVE_USER,
      notificationsPaused: false,
      notificationTypeMutes: { none: { type: 'GROUP_POST' } },
    });
  });

  it('finds admins whose profile or role grants the scope', () => {
    const scope = 'newsletter:send';
    const granting = { name: { in: [scope, ...scopesGranting(scope)] } };
    expect(adminsWithScope(scope)).toEqual({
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
    });
  });
});
