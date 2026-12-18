import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { canSeePanel, visiblePanels } from './dashboard-panels';

const admin = (scopes: string[], isSuperAdmin = false): AuthenticatedUser => ({
  id: 'admin',
  email: 'admin@example.test',
  isActive: true,
  emailVerified: true,
  tokenVersion: 0,
  isSuperAdmin,
  roles: [{ name: 'admin', scopes: [] }],
  permissionProfiles: [{ scopes: scopes.map((name) => ({ name })) }],
  member: null,
});

describe('overview panels', () => {
  it('shows only the panels an admin’s permissions cover', () => {
    expect(visiblePanels(admin(['trivia:manage']))).toEqual(['trivia']);
    expect(visiblePanels(admin(['member:read', 'events:write']))).toEqual([
      'members',
      'events',
      'celebrations',
    ]);
    expect(visiblePanels(admin([]))).toEqual([]);
  });

  it('accepts any one of a panel’s permissions', () => {
    expect(canSeePanel(admin(['testimonies:moderate']), 'activity')).toBe(true);
    expect(canSeePanel(admin(['content:publish']), 'announcements')).toBe(true);
    expect(canSeePanel(admin(['feed:moderate']), 'trivia')).toBe(false);
  });

  it('shows a super admin every panel', () => {
    expect(visiblePanels(admin([], true))).toHaveLength(7);
  });
});
