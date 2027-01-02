import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { AccountInvitesService } from '../newcomers/account-invites.service';
import { ChildInviteService } from './child-invite.service';
import type { ChildrenService } from './children.service';

const now = new Date('2026-12-12T10:00:00Z');

const record = (ageBand: string) => ({
  id: 'child',
  firstName: 'Timothy',
  lastName: 'Carter',
  birthMonth: 12,
  birthDay: 12,
  ageBand,
  ageBandSetOn: new Date('2026-12-12T00:00:00Z'),
  birthdayShared: false,
  guardians: [],
});

function setup(ageBand: string, status: 'invited' | 'existing' = 'invited') {
  const prisma = {
    member: {
      updateMany: vi.fn(),
      findUnique: vi.fn().mockResolvedValue({ id: 'new-member' }),
    },
    child: { update: vi.fn() },
    $transaction: vi.fn(),
  };
  const children = {
    memberId: vi.fn().mockResolvedValue('parent'),
    guarded: vi.fn().mockResolvedValue(record(ageBand)),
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
  it('invites a child of 15–17, moves their birthday and links the record to their account', async () => {
    const { service, prisma, invites } = setup('AGE_15_17');
    const result = await service.invite(
      'user',
      'child',
      { email: 'Timothy@Example.test' },
      now,
    );
    expect(invites.inviteOrLink).toHaveBeenCalledWith({
      email: 'Timothy@Example.test',
      firstName: 'Timothy',
      lastName: 'Carter',
    });
    expect(prisma.member.updateMany).toHaveBeenCalledWith({
      where: { userId: 'new-user', birthMonth: null, ageBand: null },
      // Their own profile gets the birthday and age range, not the year.
      data: {
        birthMonth: 12,
        birthDay: 12,
        ageBand: 'UNDER_18',
        ageBandSetOn: new Date('2026-12-12T00:00:00Z'),
      },
    });
    expect(prisma.child.update).toHaveBeenCalledWith({
      where: { id: 'child' },
      data: { memberId: 'new-member' },
    });
    expect(result).toEqual({
      name: 'Timothy Carter',
      email: 'timothy@example.test',
    });
  });

  it('refuses children under 15–17', async () => {
    const { service, invites } = setup('AGE_11_14');
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow(/from age 15/);
    expect(invites.inviteOrLink).not.toHaveBeenCalled();
  });

  it('keeps the child when the email already has an account', async () => {
    const { service, prisma } = setup('AGE_15_17', 'existing');
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow(/already has an account/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses a child who already has an account', async () => {
    const { service, invites } = setup('AGE_15_17');
    const children = (
      service as unknown as { children: { guarded: ReturnType<typeof vi.fn> } }
    ).children;
    children.guarded.mockResolvedValue({
      ...record('AGE_15_17'),
      member: {
        id: 'm',
        firstName: 'Timothy',
        lastName: 'Carter',
        user: { isActive: false },
      },
    });
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow('already has their own account');
    expect(invites.inviteOrLink).not.toHaveBeenCalled();
  });
});
