import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { GroupWallService } from './group-wall.service';

const member = {
  id: 'user-1',
  role: { name: 'member', scopes: [] },
} as unknown as AuthenticatedUser;

function service(group: unknown) {
  const prisma = {
    group: { findFirst: vi.fn().mockResolvedValue(group) },
    member: { findUnique: vi.fn().mockResolvedValue({ id: 'member-1' }) },
  } as unknown as PrismaService;
  return new GroupWallService(prisma, {} as NotificationsService);
}

describe('GroupWallService access', () => {
  it('lets group members see and post', async () => {
    const access = await service({
      id: 'g1',
      access: 'open',
      members: [{ memberId: 'member-1' }],
    }).access(member, 'youth');
    expect(access).toMatchObject({
      groupId: 'g1',
      canView: true,
      canPost: true,
      canModerate: false,
    });
  });

  it('keeps people outside the group out', async () => {
    const walls = service({ id: 'g1', access: 'closed', members: [] });
    await expect(walls.access(member, 'youth')).resolves.toMatchObject({
      canView: false,
      canPost: false,
    });
    await expect(walls.posts(member, 'youth')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      walls.createPost(member, 'youth', 'Hi'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('404s for archived or unknown groups', async () => {
    await expect(service(null).access(member, 'gone')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
