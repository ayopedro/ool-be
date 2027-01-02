import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { AccountInvitesService } from '../newcomers/account-invites.service';
import { SpousesService } from './spouses.service';

const day = (value: string) => new Date(`${value}T00:00:00Z`);
const person = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  userId: `user-${id}`,
  firstName: id === 'ruth' ? 'Ruth' : 'Boaz',
  lastName: 'Brown',
  photoUrl: null,
  spouseId: null,
  weddingDate: null,
  ...extra,
});

function setup(
  me = person('ruth'),
  other: ReturnType<typeof person> | null = person('boaz'),
  request: unknown = null,
) {
  const updateMany = vi.fn().mockResolvedValue({ count: 2 });
  const update = vi.fn().mockResolvedValue({});
  const upsert = vi.fn().mockResolvedValue({});
  const requestDelete = vi.fn().mockResolvedValue({ count: 1 });
  const spouse = vi.fn().mockResolvedValue(undefined);
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue(me),
      findUniqueOrThrow: vi.fn().mockResolvedValue(me),
      findFirst: vi.fn().mockResolvedValue(other),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany,
      update,
    },
    user: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    spouseRequest: {
      create: vi.fn().mockResolvedValue({}),
      findFirst: vi.fn().mockResolvedValue(request),
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      upsert,
      deleteMany: requestDelete,
    },
  } as Record<string, unknown>;
  prisma.$transaction = (fn: (tx: unknown) => unknown) => fn(prisma);
  const invites = {
    inviteOrLink: vi
      .fn()
      .mockResolvedValue({ userId: 'user-new', status: 'invited' }),
  };
  const service = new SpousesService(
    prisma as unknown as PrismaService,
    { spouse } as unknown as NotificationsService,
    invites as unknown as AccountInvitesService,
  );
  return {
    service,
    prisma: prisma as Record<string, Record<string, ReturnType<typeof vi.fn>>>,
    invites,
    updateMany,
    update,
    upsert,
    requestDelete,
    spouse,
  };
}

describe('SpousesService', () => {
  it('asks the other member and tells them', async () => {
    const { service, upsert, spouse } = setup();
    await service.request('user-ruth', 'boaz');
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { fromMemberId: 'ruth' },
        create: { fromMemberId: 'ruth', toMemberId: 'boaz' },
      }),
    );
    expect(spouse).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'user-boaz',
        title: 'Ruth Brown added you as their spouse',
      }),
    );
  });

  it('refuses yourself, someone already married, and wedding dates that differ', async () => {
    await expect(
      setup().service.request('user-ruth', 'ruth'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setup(
        person('ruth'),
        person('boaz', { spouseId: 'kemi' }),
      ).service.request('user-ruth', 'boaz'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      setup(
        person('ruth', { weddingDate: day('2015-06-01') }),
        person('boaz', { weddingDate: day('2015-06-02') }),
      ).service.request('user-ruth', 'boaz'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setup(person('ruth'), null).service.request('user-ruth', 'x'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('links both ways on confirming, sharing the wedding date and clearing requests', async () => {
    const from = person('boaz', { weddingDate: day('2015-06-01') });
    const { service, updateMany, update, requestDelete, spouse } = setup(
      person('ruth'),
      null,
      { from },
    );
    await service.accept('user-ruth', 'boaz');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ruth', 'boaz'] }, spouseId: null },
      data: {
        weddingDate: day('2015-06-01'),
        spouseFirstName: null,
        spouseLastName: null,
        spouseEmail: null,
      },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'ruth' },
      data: { spouseId: 'boaz' },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'boaz' },
      data: { spouseId: 'ruth' },
    });
    expect(requestDelete).toHaveBeenCalled();
    expect(spouse).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: 'user-boaz' }),
    );
  });

  it('confirms straight away when the other member already asked', async () => {
    const { service, upsert, update } = setup(person('ruth'), person('boaz'), {
      fromMemberId: 'boaz',
      from: person('boaz'),
    });
    await service.request('user-ruth', 'boaz');
    expect(upsert).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      where: { id: 'ruth' },
      data: { spouseId: 'boaz' },
    });
  });

  it('won’t link if one of them was linked in the meantime', async () => {
    const { service, updateMany } = setup(person('ruth'), null, {
      from: person('boaz'),
    });
    updateMany.mockResolvedValue({ count: 1 });
    await expect(service.accept('user-ruth', 'boaz')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('unlinks both of them', async () => {
    const { service, updateMany } = setup(person('ruth', { spouseId: 'boaz' }));
    await service.unlink('user-ruth');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ruth', 'boaz'] } },
      data: { spouseId: null },
    });
    await expect(setup().service.unlink('user-ruth')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  describe('a spouse without an account', () => {
    it('keeps their name and email, and shows them only to this member', async () => {
      const { service, update, prisma } = setup();
      prisma.member.findUnique.mockResolvedValue(
        person('ruth', {
          spouseFirstName: 'John',
          spouseLastName: 'Carter',
          spouseEmail: 'john@example.test',
        }),
      );
      const result = await service.addWithoutAccount('user-ruth', {
        firstName: ' John ',
        lastName: 'Carter',
        email: 'John@Example.test',
      });
      expect(update).toHaveBeenCalledWith({
        where: { id: 'ruth' },
        data: {
          spouseFirstName: 'John',
          spouseLastName: 'Carter',
          spouseEmail: 'john@example.test',
        },
      });
      expect(result).toMatchObject({
        alreadyHasAccount: false,
        withoutAccount: { name: 'John Carter', email: 'john@example.test' },
      });
    });

    it('sends the usual request when the email already has an account', async () => {
      const { service, prisma, upsert } = setup();
      prisma.user.findFirst.mockImplementation(({ select }) =>
        Promise.resolve(select.member ? { member: { id: 'boaz' } } : null),
      );
      const result = await service.addWithoutAccount('user-ruth', {
        firstName: 'Boaz',
        lastName: 'Brown',
        email: 'boaz@example.test',
      });
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: { fromMemberId: 'ruth', toMemberId: 'boaz' },
        }),
      );
      expect(result).toMatchObject({ alreadyHasAccount: true });
    });

    it('refuses while they have a linked spouse', async () => {
      const { service } = setup(person('ruth', { spouseId: 'boaz' }));
      await expect(
        service.addWithoutAccount('user-ruth', {
          firstName: 'John',
          lastName: 'Carter',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('invites them with the request already waiting', async () => {
      const { service, prisma, invites } = setup(
        person('ruth', {
          spouseFirstName: 'John',
          spouseLastName: 'Carter',
          spouseEmail: 'john@example.test',
        }),
      );
      prisma.member.findUnique.mockImplementation(({ where }) =>
        Promise.resolve(
          where.userId === 'user-new'
            ? { id: 'new' }
            : person('ruth', {
                spouseFirstName: 'John',
                spouseLastName: 'Carter',
                spouseEmail: 'john@example.test',
              }),
        ),
      );
      const result = await service.inviteWithoutAccount('user-ruth');
      expect(invites.inviteOrLink).toHaveBeenCalledWith({
        email: 'john@example.test',
        firstName: 'John',
        lastName: 'Carter',
      });
      expect(prisma.spouseRequest.create).toHaveBeenCalledWith({
        data: { fromMemberId: 'ruth', toMemberId: 'new' },
      });
      expect(result).toMatchObject({ invited: 'invited' });
    });

    it('asks them once they sign up with that email, and clears it', async () => {
      const { service, prisma, spouse, update } = setup();
      prisma.member.findMany.mockResolvedValue([
        person('ruth', { spouseEmail: 'boaz@example.test' }),
      ]);
      prisma.user.findMany.mockResolvedValue([{ id: 'user-boaz' }]);
      prisma.user.findFirst.mockResolvedValue({
        email: 'boaz@example.test',
        member: { id: 'boaz', spouseId: null },
      });
      await expect(service.askNewAccounts()).resolves.toBe(1);
      expect(prisma.spouseRequest.create).toHaveBeenCalledWith({
        data: { fromMemberId: 'ruth', toMemberId: 'boaz' },
      });
      expect(update).toHaveBeenCalledWith({
        where: { id: 'ruth' },
        data: { spouseEmail: null },
      });
      expect(spouse).toHaveBeenCalledWith(
        expect.objectContaining({ recipientUserId: 'user-boaz' }),
      );
    });
  });

  describe('the family name', () => {
    it('offers each surname and both together, and saves the choice for the couple', async () => {
      const { service, prisma, updateMany } = setup();
      const ruth = person('ruth', {
        lastName: 'Shaw-Carter',
        spouseId: 'boaz',
        familyName: null,
      });
      const boaz = person('boaz', {
        lastName: 'Carter',
        spouseId: 'ruth',
        familyName: null,
      });
      prisma.member.findUnique.mockImplementation(({ where }) =>
        Promise.resolve(where.id === 'boaz' ? boaz : ruth),
      );
      const state = await service.mine('user-ruth');
      expect(state).toMatchObject({
        familyName: null,
        familyNameOptions: ['Carter', 'Shaw-Carter', 'Carter & Shaw-Carter'],
        familyNameShown: 'Shaw-Carter family',
      });
      await service.setFamilyName('user-ruth', 'Shaw-Carter');
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['ruth', 'boaz'] } },
        data: { familyName: 'Shaw-Carter' },
      });
    });

    it('refuses a name not made from their surnames', async () => {
      const { service, prisma } = setup();
      prisma.member.findUnique.mockResolvedValue(
        person('ruth', { spouseLastName: 'Shaw', spouseFirstName: 'Boaz' }),
      );
      await expect(
        service.setFamilyName('user-ruth', 'Smith'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('goes back to automatic with null', async () => {
      const { service, updateMany } = setup();
      await service.setFamilyName('user-ruth', null);
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['ruth'] } },
        data: { familyName: null },
      });
    });
  });
});
