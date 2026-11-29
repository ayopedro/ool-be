import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { MemberService } from './member.service';

const now = new Date('2026-11-30T10:00:00Z');
const today = (id: string) => ({
  id,
  firstName: 'Grace',
  lastName: 'Eze',
  dateOfBirth: new Date('1990-11-30T00:00:00Z'),
  weddingDate: null,
});

function setup(posts: { content: string }[]) {
  const postsFindMany = vi.fn().mockResolvedValue(posts);
  const prisma = {
    member: {
      findMany: vi
        .fn()
        .mockResolvedValue([today('member-1'), today('member-2')]),
    },
    memberPost: { findMany: postsFindMany },
  } as unknown as PrismaService;
  return { members: new MemberService(prisma), postsFindMany };
}

describe('celebration wishes', () => {
  it('marks today’s celebrations the viewer has already wished', async () => {
    const { members, postsFindMany } = setup([
      { content: 'Happy birthday, @[Grace Eze](member-1)! 🎉' },
    ]);
    const items = await members.celebrations(
      { from: '2026-11-30', days: 7 },
      now,
      'viewer',
    );
    expect(postsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ author: { userId: 'viewer' } }),
      }),
    );
    expect(items.map((item) => [item.memberId, item.wishedByMe])).toEqual([
      ['member-1', true],
      ['member-2', false],
    ]);
  });

  it('skips the lookup without a viewer', async () => {
    const { members, postsFindMany } = setup([]);
    const items = await members.celebrations(
      { from: '2026-11-30', days: 7 },
      now,
    );
    expect(postsFindMany).not.toHaveBeenCalled();
    expect(items.every((item) => !item.wishedByMe)).toBe(true);
  });
});
