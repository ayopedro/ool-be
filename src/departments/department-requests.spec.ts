import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { DepartmentsService } from './departments.service';

const user = {
  id: 'user-1',
  roles: [
    { name: 'member', scopes: [] },
    { name: 'worker', scopes: [] },
  ],
} as unknown as AuthenticatedUser;

function setup(department: Record<string, unknown> | null) {
  const membership = vi.fn().mockResolvedValue(undefined);
  const upsert = vi.fn().mockResolvedValue({});
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'member-1',
        firstName: 'Ada',
        lastName: 'Bello',
      }),
    },
    department: { findFirst: vi.fn().mockResolvedValue(department) },
    departmentJoinRequest: { upsert, deleteMany: vi.fn() },
  } as unknown as PrismaService;
  const service = new DepartmentsService(prisma, {
    membership,
  } as unknown as NotificationsService);
  return { service, membership, upsert };
}

describe('department join requests', () => {
  it('rejects requests from non-workers', async () => {
    const { service, upsert } = setup(null);
    const member = { ...user, roles: [{ name: 'member', scopes: [] }] };
    await expect(service.requestToJoin(member, 'd1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(upsert).not.toHaveBeenCalled();
  });
  it('records the request and tells the leader', async () => {
    const { service, membership, upsert } = setup({
      name: 'Choir',
      leaderUserId: 'leader-user',
      leader: null,
      memberships: [],
    });
    await expect(service.requestToJoin(user, 'd1')).resolves.toMatchObject({
      status: 'pending',
    });
    expect(upsert).toHaveBeenCalled();
    expect(membership).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'leader-user',
        kind: 'DEPARTMENT',
      }),
    );
  });

  it('refuses people who are already members', async () => {
    const { service } = setup({
      name: 'Choir',
      leaderUserId: null,
      leader: null,
      memberships: [{ memberId: 'member-1' }],
    });
    await expect(service.requestToJoin(user, 'd1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('only lets the leader or member managers see requests', async () => {
    const { service } = setup({
      id: 'd1',
      name: 'Choir',
      leaderUserId: 'someone-else',
      leader: null,
    });
    await expect(service.requests(user, 'd1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
