import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { AccountInvitesService } from '../newcomers/account-invites.service';
import type { NotificationsService } from '../notifications/notifications.service';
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
      findUnique: vi
        .fn()
        .mockResolvedValue({ id: 'new-member', childRecord: null }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({
        firstName: 'Mary',
        lastName: 'Carter',
        title: null,
        addressByTitle: false,
        childRecord: null,
      }),
    },
    child: { update: vi.fn() },
    childLinkRequest: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  const children = {
    memberId: vi.fn().mockResolvedValue('parent'),
    guarded: vi.fn().mockResolvedValue(record(ageBand)),
  };
  const invites = {
    inviteOrLink: vi.fn().mockResolvedValue({ userId: 'new-user', status }),
  };
  const notifications = { spouse: vi.fn() };
  const service = new ChildInviteService(
    prisma as unknown as PrismaService,
    children as unknown as ChildrenService,
    invites as unknown as AccountInvitesService,
    notifications as unknown as NotificationsService,
  );
  return { service, prisma, invites, notifications };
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
      status: 'invited',
    });
  });

  it('refuses children under 15–17', async () => {
    const { service, invites } = setup('AGE_11_14');
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow(/from age 15/);
    expect(invites.inviteOrLink).not.toHaveBeenCalled();
  });

  it('asks someone who signed up themselves to confirm they are the child', async () => {
    const { service, prisma, notifications } = setup('AGE_15_17', 'existing');
    const result = await service.invite(
      'user',
      'child',
      { email: 'Tim@Example.test' },
      now,
    );
    expect(result).toEqual({
      name: 'Timothy Carter',
      email: 'tim@example.test',
      status: 'requested',
    });
    expect(prisma.childLinkRequest.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          childId: 'child',
          memberId: 'new-member',
          requestedById: 'parent',
        },
      }),
    );
    expect(notifications.spouse).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'new-user',
        title: 'Mary Carter listed you as their child',
      }),
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses an account already linked as someone’s child', async () => {
    const { service, prisma } = setup('AGE_15_17', 'existing');
    prisma.member.findUnique.mockResolvedValue({
      id: 'new-member',
      childRecord: { id: 'other-child' },
    });
    await expect(
      service.invite('user', 'child', { email: 'a@example.test' }, now),
    ).rejects.toThrow(/already linked/);
    expect(prisma.childLinkRequest.upsert).not.toHaveBeenCalled();
  });

  it('links the account when they confirm, and only for them', async () => {
    const { service, prisma, notifications } = setup('AGE_15_17');
    prisma.childLinkRequest.findUnique.mockResolvedValue({
      memberId: 'parent',
      requestedBy: { user: { id: 'mum-user' } },
      child: {
        memberId: null,
        birthMonth: 12,
        birthDay: 12,
        firstName: 'Timothy',
      },
    });
    await service.accept('user', 'child', now);
    expect(prisma.child.update).toHaveBeenCalledWith({
      where: { id: 'child' },
      data: { memberId: 'parent' },
    });
    expect(prisma.childLinkRequest.delete).toHaveBeenCalled();
    expect(notifications.spouse).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: 'mum-user' }),
    );
    prisma.childLinkRequest.findUnique.mockResolvedValue({
      memberId: 'someone-else',
      requestedBy: { user: { id: 'mum-user' } },
      child: { memberId: null, birthMonth: 1, birthDay: 1, firstName: 'T' },
    });
    await expect(service.accept('user', 'child', now)).rejects.toThrow(
      'Request not found',
    );
  });

  it('lets them or a guardian decline, and nobody else', async () => {
    const { service, prisma } = setup('AGE_15_17');
    prisma.childLinkRequest.findUnique.mockResolvedValue({
      memberId: 'teen',
      child: { guardians: [{ memberId: 'parent' }] },
    });
    await expect(service.decline('user', 'child')).resolves.toEqual({
      childId: 'child',
      removed: true,
    });
    prisma.childLinkRequest.findUnique.mockResolvedValue({
      memberId: 'teen',
      child: { guardians: [{ memberId: 'other' }] },
    });
    await expect(service.decline('user', 'child')).rejects.toThrow('not yours');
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
