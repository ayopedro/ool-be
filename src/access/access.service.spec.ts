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
  role: { name: 'admin', scopes: [{ name: 'legacy:privilege' }] },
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
  role: { name: 'member', scopes: [] },
};

describe('access management', () => {
  const tx = {
    user: { findUnique: vi.fn(), count: vi.fn(), update: vi.fn() },
    scope: { findMany: vi.fn() },
    role: { findUnique: vi.fn() },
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
  } as unknown as PrismaService);
  const dto = { name: 'Events', scopeIds: ['scope'] };

  beforeEach(() => {
    vi.resetAllMocks();
    transaction.mockImplementation((fn) => fn(tx));
    tx.user.findUnique.mockImplementation(({ where }) =>
      Promise.resolve(where.id === manager.id ? manager : member),
    );
    tx.scope.findMany.mockResolvedValue([{ id: 'scope', name: 'events:read' }]);
    tx.role.findUnique.mockResolvedValue({ id: 'role', scopes: [] });
    tx.permissionProfile.findUnique.mockResolvedValue({
      id: 'profile',
      name: 'Events',
      description: null,
      scopes: [{ id: 'scope', name: 'events:read' }],
    });
    tx.permissionProfile.create.mockResolvedValue({ id: 'profile' });
    tx.user.update.mockResolvedValue({
      id: 'target',
      role: { name: 'admin' },
      permissionProfile: { id: 'profile', name: 'Events' },
    });
  });

  it('only creates profiles with scopes the manager holds', async () => {
    await expect(service.create(manager.id, dto)).resolves.toEqual({
      id: 'profile',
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
      role: { name: 'admin', scopes: [{ name: 'unheld:scope' }] },
    });
    await expect(
      service.assign(manager.id, 'target', { role: 'member' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    tx.user.findUnique.mockResolvedValueOnce(manager).mockResolvedValueOnce({
      ...member,
      role: { name: 'admin', scopes: [] },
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
        role: { name: 'admin', scopes: [] },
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
