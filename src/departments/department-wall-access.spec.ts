import { describe, expect, it } from 'vitest';
import { departmentWallAccess } from './department-wall-access';

describe('department wall access', () => {
  it.each([
    [
      { isMember: false, isLeader: false, canViewAll: false, canEdit: false },
      { canView: false, canPost: false, canModerate: false },
    ],
    [
      { isMember: true, isLeader: false, canViewAll: false, canEdit: false },
      { canView: true, canPost: true, canModerate: false },
    ],
    [
      { isMember: false, isLeader: true, canViewAll: false, canEdit: false },
      { canView: true, canPost: true, canModerate: true },
    ],
    [
      { isMember: false, isLeader: false, canViewAll: true, canEdit: false },
      { canView: true, canPost: false, canModerate: false },
    ],
    [
      { isMember: false, isLeader: false, canViewAll: true, canEdit: true },
      { canView: true, canPost: true, canModerate: true },
    ],
  ])('%o -> %o', (input, expected) => {
    expect(departmentWallAccess(input)).toEqual({
      isMember: input.isMember,
      ...expected,
    });
  });
});
