import { ConflictException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ContentService } from './content.service';

describe('announcement publication', () => {
  afterEach(() => vi.useRealTimers());

  it('records the publication time atomically and preserves it on repeat attempts', async () => {
    const now = new Date('2026-11-29T10:00:00.000Z');
    vi.useFakeTimers().setSystemTime(now);
    const updateMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const announcement = {
      id: 'announcement',
      title: 'News',
      publishedAt: now,
    };
    const tx = {
      announcement: {
        updateMany,
        findUniqueOrThrow: vi.fn().mockResolvedValue(announcement),
        findUnique: vi
          .fn()
          .mockResolvedValue({ ...announcement, status: 'PUBLISHED' }),
      },
    };
    const prisma = {
      $transaction: (callback: (tx: unknown) => unknown) => callback(tx),
      announcement: { findMany: vi.fn() },
    } as unknown as PrismaService;
    const notify = vi.fn();
    const service = new ContentService(prisma, {
      announcementPublished: notify,
    } as unknown as NotificationsService);

    await expect(service.publish(announcement.id)).resolves.toEqual(
      announcement,
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: announcement.id, status: 'DRAFT' },
      data: { status: 'PUBLISHED', publishedAt: now },
    });
    expect(notify).toHaveBeenCalledOnce();
    vi.setSystemTime(new Date(now.getTime() + 1000));
    await expect(service.publish(announcement.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(notify).toHaveBeenCalledOnce();
  });

  it('sorts published announcements by publication time with unknown times last', () => {
    const findMany = vi.fn();
    const service = new ContentService(
      { announcement: { findMany } } as unknown as PrismaService,
      {} as NotificationsService,
    );
    service.announcements();
    expect(findMany).toHaveBeenCalledWith({
      where: { status: 'PUBLISHED' },
      orderBy: [
        { publishedAt: { sort: 'desc', nulls: 'last' } },
        { id: 'desc' },
      ],
    });
  });

  it('deletes an announcement and its notifications transactionally', async () => {
    const tx = {
      announcement: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      notification: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const service = new ContentService(
      {
        $transaction: (callback: (tx: unknown) => unknown) => callback(tx),
      } as unknown as PrismaService,
      {} as NotificationsService,
    );
    await service.deleteAnnouncement('announcement');
    expect(tx.announcement.deleteMany).toHaveBeenCalledWith({
      where: { id: 'announcement' },
    });
    expect(tx.notification.deleteMany).toHaveBeenCalledWith({
      where: { targetKind: 'ANNOUNCEMENT', targetId: 'announcement' },
    });
    tx.announcement.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.deleteAnnouncement('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(tx.notification.deleteMany).toHaveBeenCalledOnce();
  });
});

describe('special events replacing regular ones', () => {
  const sunday = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Sunday service',
    date: '2026-11-01',
    repeat: 'WEEKLY',
    repeatUntil: null,
    skipDates: [],
    departmentId: null,
    groupId: null,
  };

  function service(regular: unknown = sunday) {
    const create = vi.fn((args: { data: unknown }) =>
      Promise.resolve({ id: 'new', ...(args.data as object) }),
    );
    const tx = {
      event: { create, findUnique: vi.fn().mockResolvedValue(regular) },
    };
    const prisma = {
      $transaction: (callback: (tx: unknown) => unknown) => callback(tx),
    } as unknown as PrismaService;
    return {
      content: new ContentService(prisma, {} as NotificationsService),
      create,
    };
  }

  const special = {
    title: 'Thanksgiving service',
    date: '2026-12-06',
    times: '10am',
    replacesEventId: sunday.id,
  };

  it('links a one-off event to the regular event it replaces on that date', async () => {
    const { content, create } = service();
    await content.createEvent(special);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ replacesEventId: sunday.id }),
    });
  });

  it('refuses dates the regular event does not happen on, repeating replacements and non-church events', async () => {
    await expect(
      service().content.createEvent({ ...special, date: '2026-12-07' }),
    ).rejects.toThrow('Sunday service doesn’t happen on this date');
    await expect(
      service().content.createEvent({ ...special, repeat: 'WEEKLY' }),
    ).rejects.toThrow('Only a one-off event can replace a regular event');
    await expect(
      service({ ...sunday, departmentId: 'd1' }).content.createEvent(special),
    ).rejects.toThrow('Choose a regular church event to replace');
  });
});
