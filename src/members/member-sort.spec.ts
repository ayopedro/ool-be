import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { MemberService } from './member.service';

function setup() {
  const findMany = vi.fn().mockResolvedValue([]);
  const prisma = {
    member: { findMany, count: vi.fn().mockResolvedValue(0) },
  } as unknown as PrismaService;
  return { members: new MemberService(prisma), findMany };
}

describe('member sorting', () => {
  it('lets admins sort by most recent sign-in, never-signed-in last', async () => {
    const { members, findMany } = setup();
    await members.list({ page: 1, pageSize: 20, sort: 'recent-login' }, true);
    expect(findMany.mock.calls[0][0].orderBy[0]).toEqual({
      user: { lastLogin: { sort: 'desc', nulls: 'last' } },
    });
  });

  it('keeps the member directory in first-name order whatever is asked', async () => {
    const { members, findMany } = setup();
    await members.list({ page: 1, pageSize: 20, sort: 'name-desc' }, false);
    expect(findMany.mock.calls[0][0].orderBy[0]).toEqual({ firstName: 'asc' });
  });

  it('sorts admins by first name by default, with last name on request', async () => {
    const { members, findMany } = setup();
    await members.list({ page: 1, pageSize: 20 }, true);
    expect(findMany.mock.calls[0][0].orderBy[0]).toEqual({ firstName: 'asc' });
    await members.list(
      { page: 1, pageSize: 20, sort: 'first-name-desc' },
      true,
    );
    expect(findMany.mock.calls[1][0].orderBy[0]).toEqual({ firstName: 'desc' });
    await members.list({ page: 1, pageSize: 20, sort: 'last-name' }, true);
    expect(findMany.mock.calls[2][0].orderBy[0]).toEqual({ lastName: 'asc' });
  });
});
