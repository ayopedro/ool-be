import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { GroupsService } from './groups.service';

const worker = {
  id: 'requester',
  roles: [
    { name: 'member', scopes: [] },
    { name: 'worker', scopes: [] },
  ],
} as unknown as AuthenticatedUser;

describe('group join requests', () => {
  it("tells the group's leader and the admins who approve, once each, never the requester", async () => {
    const tx = {
      group: { findFirst: vi.fn().mockResolvedValue({ access: 'closed' }) },
      member: { findUnique: vi.fn().mockResolvedValue({ id: 'm1' }) },
      groupMember: { findUnique: vi.fn().mockResolvedValue(null) },
      groupJoinRequest: { upsert: vi.fn() },
    };
    const prisma = {
      ...tx,
      $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
      group: {
        ...tx.group,
        findUnique: vi.fn().mockResolvedValue({
          name: 'Young Couples’ Forum',
          leaderMember: { userId: 'leader' },
        }),
      },
      member: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: 'm1' })
          .mockResolvedValue({ firstName: 'Ada', lastName: 'Bello' }),
      },
      user: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: 'owner' },
            { id: 'leader' },
            { id: 'requester' },
          ]),
      },
    };
    tx.member = prisma.member;
    const membership = vi.fn();
    const service = new GroupsService(
      prisma as unknown as PrismaService,
      { membership } as unknown as NotificationsService,
    );
    await expect(service.join('g1', worker)).resolves.toEqual({
      status: 'pending',
    });
    expect(membership.mock.calls.map(([call]) => call.recipientUserId)).toEqual(
      ['leader', 'owner'],
    );
    expect(membership.mock.calls[0][0]).toMatchObject({
      title: 'New request to join',
      body: 'Ada Bello would like to join Young Couples’ Forum.',
      kind: 'GROUP',
      id: 'g1',
    });
  });
});
