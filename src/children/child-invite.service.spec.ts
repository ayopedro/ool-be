import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { AccountInvitesService } from '../newcomers/account-invites.service';
import { ChildInviteService } from './child-invite.service';
import type { ChildrenService } from './children.service';
import { openBirthDate, sealBirthDate } from '../personal-data/birth-date';

const now = new Date('2026-12-12T10:00:00Z');

function setup(
  dateOfBirth: string,
  status: 'invited' | 'existing' = 'invited',
) {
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
    guarded: vi.fn().mockResolvedValue({
      id: 'child',
      firstName: 'Tolu',
      lastName: 'Ade',
      ...sealBirthDate(new Date(`${dateOfBirth}T00:00:00Z`)),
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
  it('invites a child of 15, moves their birthday and links the record to their account', async () => {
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
      where: { userId: 'new-user', encryptedDateOfBirth: null },
      data: expect.objectContaining({
        birthMonth: 12,
        birthDay: 12,
        dateOfBirth: null,
      }),
    });
    const sealed = vi.mocked(prisma.member.updateMany).mock.calls[0][0].data;
    expect(openBirthDate(sealed.encryptedDateOfBirth)).toEqual(
      new Date('2011-12-12T00:00:00Z'),
    );
    expect(prisma.child.update).toHaveBeenCalledWith({
      where: { id: 'child' },
      data: { memberId: 'new-member' },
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

  it('refuses a child who already has an account', async () => {
    const { service, invites } = setup('2011-12-12');
    const children = (
      service as unknown as { children: { guarded: ReturnType<typeof vi.fn> } }
    ).children;
    children.guarded.mockResolvedValue({
      id: 'child',
      firstName: 'Tolu',
      lastName: 'Ade',
      ...sealBirthDate(new Date('2011-12-12T00:00:00Z')),
      member: {
        id: 'm',
        firstName: 'Tolu',
        lastName: 'Ade',
        ...sealBirthDate(null),
        user: { isActive: false },
      },
      guardians: [],
    });
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow('already has their own account');
    expect(invites.inviteOrLink).not.toHaveBeenCalled();
  });
});
