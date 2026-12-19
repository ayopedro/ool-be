import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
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
      updateMany,
      update,
    },
    spouseRequest: {
      findFirst: vi.fn().mockResolvedValue(request),
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      upsert,
      deleteMany: requestDelete,
    },
  } as Record<string, unknown>;
  prisma.$transaction = (fn: (tx: unknown) => unknown) => fn(prisma);
  const service = new SpousesService(
    prisma as unknown as PrismaService,
    { spouse } as unknown as NotificationsService,
  );
  return { service, updateMany, update, upsert, requestDelete, spouse };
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
      data: { weddingDate: day('2015-06-01') },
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
});
