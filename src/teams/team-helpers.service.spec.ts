import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import { TeamHelpersService } from './team-helpers.service';
import { hasTeamPermission } from './team-permissions';

const leader = {
  id: 'u1',
  roles: [],
  scopes: [],
} as unknown as AuthenticatedUser;
const member = {
  id: 'u2',
  roles: [],
  scopes: [],
} as unknown as AuthenticatedUser;

function setup() {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    fellowship: {
      findUnique: vi.fn(({ select }: { select: Record<string, unknown> }) =>
        Promise.resolve(
          select.leader
            ? { leader: { userId: 'u1' } }
            : { leaderMemberId: 'm1' },
        ),
      ),
    },
    fellowshipMembership: {
      findMany: vi.fn().mockResolvedValue([
        {
          permissions: [],
          member: { id: 'm1', firstName: 'Kemi', lastName: 'Ola' },
        },
        {
          permissions: ['ROTA', 'EVENTS'],
          member: { id: 'm2', firstName: 'Ada', lastName: 'Bello' },
        },
      ]),
      findFirst: vi.fn().mockResolvedValue({ permissions: ['ROTA', 'EVENTS'] }),
      updateMany,
    },
  };
  return {
    helpers: new TeamHelpersService(prisma as unknown as PrismaService),
    prisma,
    updateMany,
  };
}

describe('Team helpers', () => {
  it('lists members without the leader, and only what fellowships allow', async () => {
    const { helpers } = setup();
    await expect(helpers.list('fellowship', 'f1', leader)).resolves.toEqual({
      available: ['ROTA', 'REQUESTS', 'WALL'],
      members: [
        {
          memberId: 'm2',
          firstName: 'Ada',
          lastName: 'Bello',
          permissions: ['ROTA'],
        },
      ],
    });
  });

  it('lets only the leader hand things out', async () => {
    const { helpers, updateMany } = setup();
    await expect(
      helpers.set('fellowship', 'f1', 'm2', ['ROTA'], member),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      helpers.set('fellowship', 'f1', 'm2', ['WALL', 'ROTA', 'ROTA'], leader),
    ).resolves.toEqual({ memberId: 'm2', permissions: ['ROTA', 'WALL'] });
    expect(updateMany).toHaveBeenCalledWith({
      where: { fellowshipId: 'f1', memberId: 'm2' },
      data: { permissions: ['ROTA', 'WALL'] },
    });
  });

  it('refuses events for house fellowships, the leader, and non-members', async () => {
    const { helpers, updateMany } = setup();
    await expect(
      helpers.set('fellowship', 'f1', 'm2', ['EVENTS'], leader),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      helpers.set('fellowship', 'f1', 'm1', ['ROTA'], leader),
    ).rejects.toBeInstanceOf(BadRequestException);
    updateMany.mockResolvedValue({ count: 0 });
    await expect(
      helpers.set('fellowship', 'f1', 'm9', ['ROTA'], leader),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('checks a member’s permission, ignoring ones the team can’t have', async () => {
    const { prisma } = setup();
    const db = prisma as unknown as PrismaService;
    await expect(
      hasTeamPermission(db, 'fellowship', 'f1', 'u2', 'ROTA'),
    ).resolves.toBe(true);
    await expect(
      hasTeamPermission(db, 'fellowship', 'f1', 'u2', 'EVENTS'),
    ).resolves.toBe(false);
    prisma.fellowshipMembership.findFirst.mockResolvedValue(null);
    await expect(
      hasTeamPermission(db, 'fellowship', 'f1', 'u2', 'ROTA'),
    ).resolves.toBe(false);
  });

  it('keeps a department’s helpers to its leader, even from admins', async () => {
    const findFirst = vi.fn().mockResolvedValue({
      leaderUserId: 'u1',
      leader: null,
    });
    const helpers = new TeamHelpersService({
      department: { findFirst },
    } as unknown as PrismaService);
    const admin = {
      id: 'u3',
      isSuperAdmin: true,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfiles: [],
    } as unknown as AuthenticatedUser;
    await expect(
      helpers.list('department', 'd1', admin),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      helpers.list('department', 'd1', member),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
