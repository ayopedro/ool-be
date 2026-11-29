import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRAYER_DEPARTMENT_SLUG,
  prayerAccess,
  prayerDepartmentSlug,
} from './prayer-access';

describe('prayer wall access', () => {
  it.each([
    [
      {
        isSuperAdmin: false,
        isDepartmentMember: false,
        isDepartmentLeader: false,
      },
      { canView: false, canManage: false },
    ],
    [
      {
        isSuperAdmin: false,
        isDepartmentMember: true,
        isDepartmentLeader: false,
      },
      { canView: true, canManage: false },
    ],
    [
      {
        isSuperAdmin: false,
        isDepartmentMember: false,
        isDepartmentLeader: true,
      },
      { canView: true, canManage: true },
    ],
    [
      {
        isSuperAdmin: true,
        isDepartmentMember: false,
        isDepartmentLeader: false,
      },
      { canView: true, canManage: true },
    ],
  ])('grants %o -> %o', (input, expected) => {
    expect(prayerAccess(input)).toEqual(expected);
  });

  it('uses the configured department slug or the default', () => {
    expect(prayerDepartmentSlug({})).toBe(DEFAULT_PRAYER_DEPARTMENT_SLUG);
    expect(
      prayerDepartmentSlug({ PRAYER_WALL_DEPARTMENT_SLUG: ' prayer-team ' }),
    ).toBe('prayer-team');
    expect(prayerDepartmentSlug({ PRAYER_WALL_DEPARTMENT_SLUG: '  ' })).toBe(
      DEFAULT_PRAYER_DEPARTMENT_SLUG,
    );
  });
});
