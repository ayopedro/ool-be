import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { AccessService } from './access.service';

const manager = {
  id: 'manager',
  email: 'manager@example.test',
  isActive: true,
  emailVerified: true,
  tokenVersion: 0,
  permissionProfileId: 'own-profile',
  roles: [{ name: 'admin', scopes: [{ name: 'legacy:privilege' }] }],
  permissionProfile: {
    scopes: [{ name: 'access:manage' }, { name: 'events:read' }],
  },
  member: null,
};
const member = {
  ...manager,
  id: 'target',
  permissionProfileId: null,
  permissionProfile: null,
  roles: [{ name: 'member', scopes: [] }],
};

describe('access management', () => {
  const findUsers = vi.fn();
  const countUsers = vi.fn();
  const tx = {
    user: { findUnique: vi.fn(), count: vi.fn(), update: vi.fn() },
    scope: { findMany: vi.fn() },
    role: { findMany: vi.fn() },
    permissionProfile: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  const transaction = vi.fn();
  const service = new AccessService({
    $transaction: transaction,
    user: { findMany: findUsers, count: countUsers },
  } as unknown as PrismaService);
  const dto = { name: 'Events', scopeIds: ['scope'] };

  beforeEach(() => {
    vi.resetAllMocks();
    transaction.mockImplementation((fn) => fn(tx));
    tx.user.findUnique.mockImplementation(({ where }) =>
      Promise.resolve(where.id === manager.id ? manager : member),
    );
    tx.scope.findMany.mockResolvedValue([{ id: 'scope', name: 'events:read' }]);
    tx.role.findMany.mockImplementation(({ where }) =>
      Promise.resolve(
        where.name.in.map((name: string) => ({ id: name, scopes: [] })),
      ),
    );
    tx.permissionProfile.findUnique.mockResolvedValue({
      id: 'profile',
      name: 'Events',
      description: null,
      scopes: [{ id: 'scope', name: 'events:read' }],
    });

    tx.permissionProfile.create.mockResolvedValue({
      id: 'profile',
      scopes: [],
    });
    tx.user.update.mockResolvedValue({
      id: 'target',
      roles: [{ name: 'admin' }],
      permissionProfile: { id: 'profile', name: 'Events' },
    });
  });

  it('assigns the member role alongside worker, including when worker is the only requested role', async () => {
    tx.user.update.mockResolvedValue({
      id: 'target',
      roles: [{ name: 'member' }, { name: 'worker' }],
      permissionProfile: null,
    });
    await service.assign(manager.id, 'target', { roles: ['worker'] });
    expect(tx.role.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name: { in: ['worker', 'member'] } },
      }),
    );
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          roles: { set: [{ id: 'worker' }, { id: 'member' }] },
        }),
      }),
    );
  });

  it('lists members alphabetically when no search is given', async () => {
    findUsers.mockResolvedValue([]);
    countUsers.mockResolvedValue(0);
    await service.users({ page: 1, pageSize: 20 });
    expect(findUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { member: { isNot: null } },
        orderBy: [
          { member: { firstName: 'asc' } },
          { member: { lastName: 'asc' } },
          { id: 'asc' },
        ],
      }),
    );
  });

  it('searches account identity with literal terms and paginates minimal results', async () => {
    findUsers.mockResolvedValue([
      {
        id: 'target',
        email: 'target@example.test',
        member: { firstName: 'Alice', lastName: 'Smith' },
        roles: [{ name: 'admin' }],
        permissionProfile: { name: 'Content editor' },
      },
      {
        id: 'unprofiled',
        email: 'other@example.test',
        member: null,
        roles: [{ name: 'member' }],
        permissionProfile: null,
      },
    ]);
    countUsers.mockResolvedValue(5);
    await expect(
      service.users({ search: 'Smith A_%', page: 2, pageSize: 2 }),
    ).resolves.toEqual({
      data: [
        {
          id: 'target',
          email: 'target@example.test',
          firstName: 'Alice',
          lastName: 'Smith',
          role: 'admin',
          roles: ['admin'],
          permissionProfile: 'Content editor',
        },
        {
          id: 'unprofiled',
          email: 'other@example.test',
          firstName: null,
          lastName: null,
          role: 'member',
          roles: ['member'],
          permissionProfile: null,
        },
      ],
      total: 5,
      page: 2,
      pageSize: 2,
      totalPages: 3,
    });
    const where = {
      OR: [
        { email: { contains: 'Smith A\\_\\%', mode: 'insensitive' } },
        {
          member: {
            AND: [
              {
                OR: [
                  { firstName: { contains: 'Smith', mode: 'insensitive' } },
                  { lastName: { contains: 'Smith', mode: 'insensitive' } },
                ],
              },
              {
                OR: [
                  { firstName: { contains: 'A\\_\\%', mode: 'insensitive' } },
                  { lastName: { contains: 'A\\_\\%', mode: 'insensitive' } },
                ],
              },
            ],
          },
        },
      ],
    };
    expect(findUsers).toHaveBeenCalledWith({
      where,
      select: {
        id: true,
        email: true,
        member: { select: { firstName: true, lastName: true } },
        roles: { select: { name: true } },
        permissionProfile: { select: { name: true } },
      },
      orderBy: [{ email: 'asc' }, { id: 'asc' }],
      skip: 2,
      take: 2,
    });
    expect(countUsers).toHaveBeenCalledWith({ where });
  });

  it('only creates profiles with scopes the manager holds', async () => {
    await expect(service.create(manager.id, dto)).resolves.toEqual({
      id: 'profile',
      scopes: [],
    });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable',
    });
    tx.scope.findMany.mockResolvedValueOnce([
      { id: 'scope', name: 'legacy:privilege' },
    ]);
    await expect(service.create(manager.id, dto)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    tx.scope.findMany.mockResolvedValueOnce([]);
    await expect(service.create(manager.id, dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects editing the manager profile and profiles with higher existing privileges', async () => {
    await expect(
      service.update(manager.id, 'own-profile', dto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    tx.permissionProfile.findUnique.mockResolvedValueOnce({
      id: 'profile',
      scopes: [{ name: 'unheld:scope' }],
    });
    await expect(
      service.update(manager.id, 'profile', dto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.permissionProfile.update).not.toHaveBeenCalled();
  });

  it('does not delete an assigned profile', async () => {
    tx.user.count.mockResolvedValue(1);
    await expect(service.remove(manager.id, 'profile')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.permissionProfile.delete).not.toHaveBeenCalled();
  });

  it('assigns a profile but prevents self changes and assigning unheld scopes', async () => {
    await expect(
      service.assign(manager.id, 'target', {
        role: 'admin',
        permissionProfileId: 'profile',
      }),
    ).resolves.toMatchObject({
      role: 'admin',
      permissionProfile: { id: 'profile' },
    });
    await expect(
      service.assign(manager.id, manager.id, { role: 'member' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    tx.permissionProfile.findUnique.mockResolvedValueOnce({
      id: 'profile',
      scopes: [{ name: 'unheld:scope' }],
    });
    await expect(
      service.assign(manager.id, 'target', {
        role: 'admin',
        permissionProfileId: 'profile',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('protects existing higher privileges and the last usable admin', async () => {
    tx.user.findUnique.mockResolvedValueOnce(manager).mockResolvedValueOnce({
      ...member,
      roles: [{ name: 'admin', scopes: [{ name: 'unheld:scope' }] }],
    });
    await expect(
      service.assign(manager.id, 'target', { role: 'member' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    tx.user.findUnique.mockResolvedValueOnce(manager).mockResolvedValueOnce({
      ...member,
      roles: [{ name: 'admin', scopes: [] }],
    });
    tx.user.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    await expect(
      service.assign(manager.id, 'target', { role: 'member' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('rechecks management authorization in the write transaction', async () => {
    tx.user.findUnique.mockResolvedValueOnce({
      ...manager,
      permissionProfile: { scopes: [] },
    });
    await expect(service.create(manager.id, dto)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.permissionProfile.create).not.toHaveBeenCalled();
  });

  it('prevents demoting the super admin and permits counselling delegation', async () => {
    const superAdmin = { ...manager, isSuperAdmin: true };
    tx.user.findUnique.mockResolvedValueOnce(manager).mockResolvedValueOnce({
      ...superAdmin,
      id: 'target',
    });
    await expect(
      service.assign(manager.id, 'target', { role: 'member' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    tx.user.findUnique.mockResolvedValueOnce(superAdmin);
    tx.scope.findMany.mockResolvedValueOnce([
      { id: 'scope', name: 'counselling:read' },
    ]);
    await expect(service.create(manager.id, dto)).resolves.toEqual({
      id: 'profile',
      scopes: [],
    });
    tx.user.findUnique.mockResolvedValueOnce(superAdmin);
    await expect(
      service.assign(manager.id, manager.id, {
        role: 'admin',
        permissionProfileId: 'profile',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    tx.user.findUnique.mockResolvedValueOnce(superAdmin);
    await expect(
      service.update(manager.id, 'own-profile', dto),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows a counselling-authorized manager to assign a profile to the super admin', async () => {
    tx.user.findUnique
      .mockResolvedValueOnce({
        ...manager,
        permissionProfile: {
          scopes: [{ name: 'access:manage' }, { name: 'counselling:read' }],
        },
      })
      .mockResolvedValueOnce({
        ...member,
        roles: [{ name: 'admin', scopes: [] }],
        isSuperAdmin: true,
      });
    tx.permissionProfile.findUnique.mockResolvedValueOnce({
      id: 'profile',
      scopes: [{ name: 'counselling:read' }],
    });
    await expect(
      service.assign(manager.id, 'target', {
        role: 'admin',
        permissionProfileId: 'profile',
      }),
    ).resolves.toMatchObject({ role: 'admin' });
  });
});

describe('scope descriptions', () => {
  it('labels scopes and orders them by catalog category', async () => {
    const findMany = vi.fn().mockResolvedValue([
      { id: '2', name: 'testimonies:moderate' },
      { id: '3', name: 'legacy:thing' },
      { id: '1', name: 'access:read' },
    ]);
    const service = new AccessService({
      scope: { findMany },
    } as unknown as PrismaService);
    const scopes = await service.scopes();
    expect(scopes.map((scope) => scope.name)).toEqual([
      'access:read',
      'testimonies:moderate',
      'legacy:thing',
    ]);
    expect(scopes[0]).toMatchObject({
      id: '1',
      label: 'View access settings',
      category: 'Access & permissions',
    });
    expect(scopes[2]).toMatchObject({
      label: 'legacy:thing',
      category: 'Other',
    });
  });

  it('labels the scopes inside each profile', async () => {
    const service = new AccessService({
      permissionProfile: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'p',
            name: 'Comms',
            description: null,
            scopes: [{ id: 's', name: 'newsletter:send' }],
          },
        ]),
      },
    } as unknown as PrismaService);
    const [profile] = await service.profiles();
    expect(profile.scopes[0]).toMatchObject({
      name: 'newsletter:send',
      label: 'Send newsletters',
    });
  });
});

describe('scope sync', () => {
  it('adds missing catalog scopes without deleting unknown ones', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const findMany = vi
      .fn()
      .mockResolvedValue([{ name: 'access:read' }, { name: 'legacy:thing' }]);
    const deleteMany = vi.fn();
    const service = new AccessService({
      scope: { createMany, findMany, deleteMany },
    } as unknown as PrismaService);
    await service.syncScopes();
    expect(createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        { name: 'access:read' },
        { name: 'feed:moderate' },
      ]),
      skipDuplicates: true,
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
