import { describe, expect, it } from 'vitest';
import { departmentWallAccess } from './department-wall-access';

describe('department wall access', () => {
  it.each([
    [
      { isMember: false, isLeader: false, canViewAll: false, canEdit: false },
      { canView: false, canPost: false, canModerate: false, canManage: false },
    ],
    [
      { isMember: true, isLeader: false, canViewAll: false, canEdit: false },
      { canView: true, canPost: true, canModerate: false, canManage: false },
    ],
    [
      { isMember: false, isLeader: true, canViewAll: false, canEdit: false },
      { canView: true, canPost: true, canModerate: true, canManage: true },
    ],
    [
      { isMember: false, isLeader: false, canViewAll: true, canEdit: false },
      { canView: true, canPost: false, canModerate: false, canManage: false },
    ],
    [
      { isMember: false, isLeader: false, canViewAll: true, canEdit: true },
      { canView: true, canPost: true, canModerate: true, canManage: true },
    ],
  ])('%o -> %o', (input, expected) => {
    expect(departmentWallAccess(input)).toEqual({
      isMember: input.isMember,
      isLeader: input.isLeader,
      permissions: [],
      ...expected,
    });
  });

  it('lets a member the leader handed the wall to moderate it', () => {
    expect(
      departmentWallAccess({
        isMember: true,
        isLeader: false,
        canViewAll: false,
        canEdit: false,
        permissions: ['WALL', 'ROTA'],
      }),
    ).toMatchObject({ canModerate: true, canManage: false });
  });

  it('drops handed-out permissions once they are no longer a member', () => {
    expect(
      departmentWallAccess({
        isMember: false,
        isLeader: false,
        canViewAll: true,
        canEdit: false,
        permissions: ['WALL'],
      }),
    ).toMatchObject({ canModerate: false, permissions: [] });
  });
});
