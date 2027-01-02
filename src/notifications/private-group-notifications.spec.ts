import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { NotificationsService } from './notifications.service';

describe('private group notifications', () => {
  it('only exposes private group notifications to current members or their leader', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new NotificationsService({
      notification: { findMany },
    } as unknown as PrismaService);
    await service.list('user-1', {});
    expect(findMany.mock.calls[0][0].where.AND[0]).toEqual({
      userId: 'user-1',
      AND: [
        {
          OR: [
            { fellowshipId: null },
            {
              fellowship: {
                memberships: { some: { member: { userId: 'user-1' } } },
              },
            },
          ],
        },
        {
          OR: [
            { groupId: null },
            { group: { isPrivate: false } },
            { group: { members: { some: { member: { userId: 'user-1' } } } } },
            { group: { leaderMember: { userId: 'user-1' } } },
          ],
        },
      ],
    });
  });
});
