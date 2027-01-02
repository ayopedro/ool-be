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
  firstName: id === 'ada' ? 'Ada' : 'Tobi',
  lastName: 'Bello',
  photoUrl: null,
  spouseId: null,
  weddingDate: null,
  ...extra,
});

function setup(
  me = person('ada'),
  other: ReturnType<typeof person> | null = person('tobi'),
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
    await service.request('user-ada', 'tobi');
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { fromMemberId: 'ada' },
        create: { fromMemberId: 'ada', toMemberId: 'tobi' },
      }),
    );
    expect(spouse).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'user-tobi',
        title: 'Ada Bello added you as their spouse',
      }),
    );
  });

  it('refuses yourself, someone already married, and wedding dates that differ', async () => {
    await expect(
      setup().service.request('user-ada', 'ada'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setup(
        person('ada'),
        person('tobi', { spouseId: 'kemi' }),
      ).service.request('user-ada', 'tobi'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      setup(
        person('ada', { weddingDate: day('2015-06-01') }),
        person('tobi', { weddingDate: day('2015-06-02') }),
      ).service.request('user-ada', 'tobi'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      setup(person('ada'), null).service.request('user-ada', 'x'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('links both ways on confirming, sharing the wedding date and clearing requests', async () => {
    const from = person('tobi', { weddingDate: day('2015-06-01') });
    const { service, updateMany, update, requestDelete, spouse } = setup(
      person('ada'),
      null,
      { from },
    );
    await service.accept('user-ada', 'tobi');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ada', 'tobi'] }, spouseId: null },
      data: {
        weddingDate: day('2015-06-01'),
        spouseFirstName: null,
        spouseLastName: null,
        spouseEmail: null,
      },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'ada' },
      data: { spouseId: 'tobi' },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'tobi' },
      data: { spouseId: 'ada' },
    });
    expect(requestDelete).toHaveBeenCalled();
    expect(spouse).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: 'user-tobi' }),
    );
  });

  it('confirms straight away when the other member already asked', async () => {
    const { service, upsert, update } = setup(person('ada'), person('tobi'), {
      fromMemberId: 'tobi',
      from: person('tobi'),
    });
    await service.request('user-ada', 'tobi');
    expect(upsert).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      where: { id: 'ada' },
      data: { spouseId: 'tobi' },
    });
  });

  it('won’t link if one of them was linked in the meantime', async () => {
    const { service, updateMany } = setup(person('ada'), null, {
      from: person('tobi'),
    });
    updateMany.mockResolvedValue({ count: 1 });
    await expect(service.accept('user-ada', 'tobi')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('unlinks both of them', async () => {
    const { service, updateMany } = setup(person('ada', { spouseId: 'tobi' }));
    await service.unlink('user-ada');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ada', 'tobi'] } },
      data: { spouseId: null },
    });
    await expect(setup().service.unlink('user-ada')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  describe('a spouse without an account', () => {
    it('keeps their name and email, and shows them only to this member', async () => {
      const { service, update, prisma } = setup();
      prisma.member.findUnique.mockResolvedValue(
        person('ada', {
          spouseFirstName: 'John',
          spouseLastName: 'Carter',
          spouseEmail: 'john@example.test',
        }),
      );
      const result = await service.addWithoutAccount('user-ada', {
        firstName: ' John ',
        lastName: 'Carter',
        email: 'John@Example.test',
      });
      expect(update).toHaveBeenCalledWith({
        where: { id: 'ada' },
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
        Promise.resolve(select.member ? { member: { id: 'tobi' } } : null),
      );
      const result = await service.addWithoutAccount('user-ada', {
        firstName: 'Tobi',
        lastName: 'Bello',
        email: 'tobi@example.test',
      });
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: { fromMemberId: 'ada', toMemberId: 'tobi' },
        }),
      );
      expect(result).toMatchObject({ alreadyHasAccount: true });
    });

    it('refuses while they have a linked spouse', async () => {
      const { service } = setup(person('ada', { spouseId: 'tobi' }));
      await expect(
        service.addWithoutAccount('user-ada', {
          firstName: 'John',
          lastName: 'Carter',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('invites them with the request already waiting', async () => {
      const { service, prisma, invites } = setup(
        person('ada', {
          spouseFirstName: 'John',
          spouseLastName: 'Carter',
          spouseEmail: 'john@example.test',
        }),
      );
      prisma.member.findUnique.mockImplementation(({ where }) =>
        Promise.resolve(
          where.userId === 'user-new'
            ? { id: 'new' }
            : person('ada', {
                spouseFirstName: 'John',
                spouseLastName: 'Carter',
                spouseEmail: 'john@example.test',
              }),
        ),
      );
      const result = await service.inviteWithoutAccount('user-ada');
      expect(invites.inviteOrLink).toHaveBeenCalledWith({
        email: 'john@example.test',
        firstName: 'John',
        lastName: 'Carter',
      });
      expect(prisma.spouseRequest.create).toHaveBeenCalledWith({
        data: { fromMemberId: 'ada', toMemberId: 'new' },
      });
      expect(result).toMatchObject({ invited: 'invited' });
    });

    it('asks them once they sign up with that email, and clears it', async () => {
      const { service, prisma, spouse, update } = setup();
      prisma.member.findMany.mockResolvedValue([
        person('ada', { spouseEmail: 'tobi@example.test' }),
      ]);
      prisma.user.findMany.mockResolvedValue([{ id: 'user-tobi' }]);
      prisma.user.findFirst.mockResolvedValue({
        email: 'tobi@example.test',
        member: { id: 'tobi', spouseId: null },
      });
      await expect(service.askNewAccounts()).resolves.toBe(1);
      expect(prisma.spouseRequest.create).toHaveBeenCalledWith({
        data: { fromMemberId: 'ada', toMemberId: 'tobi' },
      });
      expect(update).toHaveBeenCalledWith({
        where: { id: 'ada' },
        data: { spouseEmail: null },
      });
      expect(spouse).toHaveBeenCalledWith(
        expect.objectContaining({ recipientUserId: 'user-tobi' }),
      );
    });
  });
});
