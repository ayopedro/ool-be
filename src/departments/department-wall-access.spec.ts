import { describe, expect, it } from 'vitest';
import {
  decodeWallCursor,
  departmentWallAccess,
  encodeWallCursor,
} from './department-wall-access';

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

  it('round-trips cursors and rejects bad ones', () => {
    const cursor = { createdAt: new Date('2026-11-29T10:00:00Z'), id: 'abc' };
    expect(decodeWallCursor(encodeWallCursor(cursor))).toEqual(cursor);
    expect(decodeWallCursor('not-a-cursor')).toBeNull();
    expect(
      decodeWallCursor(
        Buffer.from('{"createdAt":"nope","id":"x"}').toString('base64url'),
      ),
    ).toBeNull();
  });
});
