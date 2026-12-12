import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { AccountInvitesService } from '../newcomers/account-invites.service';
import { ChildInviteService } from './child-invite.service';
import type { ChildrenService } from './children.service';

const now = new Date('2026-12-12T10:00:00Z');

function setup(
  dateOfBirth: string,
  status: 'invited' | 'existing' = 'invited',
) {
  const prisma = {
    member: { updateMany: vi.fn() },
    child: { delete: vi.fn() },
    $transaction: vi.fn(),
  };
  const children = {
    memberId: vi.fn().mockResolvedValue('parent'),
    guarded: vi.fn().mockResolvedValue({
      id: 'child',
      firstName: 'Tolu',
      lastName: 'Ade',
      dateOfBirth: new Date(`${dateOfBirth}T00:00:00Z`),
      guardians: [],
    }),
  };
  const invites = {
    inviteOrLink: vi.fn().mockResolvedValue({ userId: 'new-user', status }),
  };
  const service = new ChildInviteService(
    prisma as unknown as PrismaService,
    children as unknown as ChildrenService,
    invites as unknown as AccountInvitesService,
  );
  return { service, prisma, invites };
}

describe('ChildInviteService', () => {
  it('invites a child of 15, moves their birthday and removes the child record', async () => {
    const { service, prisma, invites } = setup('2011-12-12');
    const result = await service.invite(
      'user',
      'child',
      { email: 'Tolu@Example.test' },
      now,
    );
    expect(invites.inviteOrLink).toHaveBeenCalledWith({
      email: 'Tolu@Example.test',
      firstName: 'Tolu',
      lastName: 'Ade',
    });
    expect(prisma.member.updateMany).toHaveBeenCalledWith({
      where: { userId: 'new-user', dateOfBirth: null },
      data: { dateOfBirth: new Date('2011-12-12T00:00:00Z') },
    });
    expect(prisma.child.delete).toHaveBeenCalledWith({
      where: { id: 'child' },
    });
    expect(result).toEqual({ name: 'Tolu Ade', email: 'tolu@example.test' });
  });

  it('refuses children under 15', async () => {
    const { service, invites } = setup('2011-12-13');
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow(/from age 15/);
    expect(invites.inviteOrLink).not.toHaveBeenCalled();
  });

  it('keeps the child when the email already has an account', async () => {
    const { service, prisma } = setup('2010-01-01', 'existing');
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow(/already has an account/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
