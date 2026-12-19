import { ConflictException, ForbiddenException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { MemberService } from './member.service';

function setup(
  overrides: Record<string, unknown> = {},
  passwordHash: string | null = null,
) {
  const member = {
    id: 'm1',
    userId: 'u1',
    firstName: 'Ada',
    lastName: 'Bello',
    user: { deletedAt: null, isSuperAdmin: false, roles: [] },
    ledFellowships: [],
    ...overrides,
  };
  const noop = { deleteMany: vi.fn().mockResolvedValue({}) };
  const memberUpdate = vi.fn().mockResolvedValue({});
  const userUpdate = vi.fn().mockResolvedValue({});
  const tx = new Proxy(
    {
      member: {
        findUnique: vi.fn().mockResolvedValue({
          ...member,
          user: { ...member.user, passwordHash },
        }),
        update: memberUpdate,
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: { update: userUpdate },
      department: { updateMany: vi.fn() },
      child: { updateMany: vi.fn() },
      group: { updateMany: vi.fn() },
    } as Record<string, unknown>,
    { get: (target, key: string) => target[key] ?? noop },
  );
  const prisma = {
    member: tx.member,
    $transaction: (fn: (t: unknown) => unknown) => fn(tx),
  } as unknown as PrismaService;
  return { service: new MemberService(prisma), memberUpdate, userUpdate };
}

describe('member delete', () => {
  it('scrubs the account but keeps the rows, and returns the old name', async () => {
    const { service, memberUpdate, userUpdate } = setup();
    await expect(service.remove('m1', 'admin-1')).resolves.toBe('Ada Bello');
    expect(memberUpdate.mock.calls[0][0].data).toMatchObject({
      firstName: 'Deactivated',
      lastName: 'account',
      phone: null,
    });
    expect(userUpdate.mock.calls[0][0].data).toMatchObject({
      email: 'deleted-u1@deleted.invalid',
      isActive: false,
      passwordHash: null,
    });
  });

  it('refuses yourself, admins and fellowship leaders', async () => {
    await expect(setup().service.remove('m1', 'u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      setup({
        user: {
          deletedAt: null,
          isSuperAdmin: false,
          roles: [{ name: 'admin' }],
        },
      }).service.remove('m1', 'x'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      setup({ ledFellowships: [{ id: 'f' }] }).service.remove('m1', 'x'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('deleting your own account', () => {
  it('needs the right password when the account has one', async () => {
    const hash = await argon2.hash('correct horse');
    const { service, userUpdate } = setup({}, hash);
    await expect(service.removeOwn('u1', 'wrong')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.removeOwn('u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(userUpdate).not.toHaveBeenCalled();
    await expect(service.removeOwn('u1', 'correct horse')).resolves.toBe(
      'Ada Bello',
    );
    expect(userUpdate).toHaveBeenCalledOnce();
  });

  it('still blocks admins', async () => {
    const { service } = setup({
      user: { deletedAt: null, isSuperAdmin: true, roles: [] },
    });
    await expect(service.removeOwn('u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
