import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOLLOW_UP_DEPARTMENT_SLUG,
  followUpDepartmentSlug,
  newcomersAccess,
} from './newcomers-access';

const nobody = {
  isAdminWithScope: false,
  isDepartmentMember: false,
  isDepartmentLeader: false,
};

describe('newcomersAccess', () => {
  it('lets the Follow-Up department and admins with the scope follow up', () => {
    expect(newcomersAccess(nobody).canView).toBe(false);
    expect(
      newcomersAccess({ ...nobody, isDepartmentMember: true }).canView,
    ).toBe(true);
    expect(
      newcomersAccess({ ...nobody, isDepartmentLeader: true }).canView,
    ).toBe(true);
    expect(newcomersAccess({ ...nobody, isAdminWithScope: true }).canView).toBe(
      true,
    );
  });
});

describe('followUpDepartmentSlug', () => {
  it('defaults to follow-up and can be changed', () => {
    expect(followUpDepartmentSlug({})).toBe(DEFAULT_FOLLOW_UP_DEPARTMENT_SLUG);
    expect(
      followUpDepartmentSlug({ FOLLOW_UP_DEPARTMENT_SLUG: ' welcome ' }),
    ).toBe('welcome');
    expect(followUpDepartmentSlug({ FOLLOW_UP_DEPARTMENT_SLUG: ' ' })).toBe(
      'follow-up',
    );
  });
});
