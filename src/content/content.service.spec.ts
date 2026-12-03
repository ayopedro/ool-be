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
      where: {
        id: announcement.id,
        status: { in: ['DRAFT', 'PENDING_APPROVAL'] },
      },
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

describe('event announcement drafts', () => {
  it.each([
    ['https://example.test/event.jpg', 'People worshipping'],
    [null, null],
  ])('copies the event image and description into the draft', async (imageUrl, imageAlt) => {
    const event = {
      id: 'event',
      title: 'Gathering',
      description: 'Meet together',
      date: '2027-01-02',
      location: 'Hall',
      imageUrl,
      imageAlt,
    };
    const createAnnouncement = vi.fn().mockImplementation(({ data }) =>
      Promise.resolve({ id: 'announcement', ...data }),
    );
    const tx = {
      event: { create: vi.fn().mockResolvedValue(event) },
      announcement: { create: createAnnouncement },
    };
    const prisma = {
      $transaction: (callback: (tx: unknown) => unknown) => callback(tx),
    } as unknown as PrismaService;
    const service = new ContentService(prisma, {} as NotificationsService);

    await service.createEvent({
      title: event.title,
      date: event.date,
      times: '10am',
      createAnnouncement: true,
    });

    expect(createAnnouncement).toHaveBeenCalledWith({
      data: {
        title: event.title,
        body: event.description,
        date: event.date,
        location: event.location,
        eventId: event.id,
        imageUrl,
        imageAlt,
      },
    });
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

  it('only considers published replacement dates when calculating the next public service', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const findUnique = vi.fn().mockResolvedValue(null);
    const content = new ContentService(
      { event: { findMany, findUnique } } as unknown as PrismaService,
      {} as NotificationsService,
    );
    await content.events();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          replacements: { where: { status: 'PUBLISHED' }, select: { date: true } },
        }),
      }),
    );
    await expect(content.event('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          replacements: { where: { status: 'PUBLISHED' }, select: { date: true } },
        }),
      }),
    );
  });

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

describe('content approval', () => {
  const service = (prisma: unknown) =>
    new ContentService(prisma as PrismaService, {} as NotificationsService);

  it('submits only drafts and rejects only pending announcements', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const findUniqueOrThrow = vi.fn().mockResolvedValue({ id: 'a' });
    const content = service({
      announcement: { updateMany, findUniqueOrThrow },
    });
    await content.submit('a');
    expect(updateMany).toHaveBeenLastCalledWith({
      where: { id: 'a', status: { in: ['DRAFT'] } },
      data: { status: 'PENDING_APPROVAL' },
    });
    await content.reject('a');
    expect(updateMany).toHaveBeenLastCalledWith({
      where: { id: 'a', status: { in: ['PENDING_APPROVAL'] } },
      data: { status: 'DRAFT' },
    });
  });

  it('refuses to move an announcement that is not in the right state', async () => {
    const content = service({
      announcement: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue({ id: 'a' }),
      },
    });
    await expect(content.submit('a')).rejects.toBeInstanceOf(ConflictException);
  });

  it('only lists published events publicly and hides unpublished ones by id', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const content = service({
      event: {
        findMany,
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: 'e', status: 'PENDING_APPROVAL' }),
      },
    });
    await content.events();
    expect(findMany.mock.calls[0][0].where.status).toBe('PUBLISHED');
    await expect(content.event('e')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('approves an event only from draft or pending', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const content = service({
      event: {
        updateMany,
        findUnique: vi.fn().mockResolvedValue({ id: 'e' }),
      },
    });
    await expect(
      content.moveEvent('e', ['PENDING_APPROVAL'], 'PUBLISHED'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'e', status: { in: ['PENDING_APPROVAL'] } },
      data: { status: 'PUBLISHED' },
    });
  });
});

describe('events over several days', () => {
  function service() {
    const create = vi.fn((args: { data: unknown }) =>
      Promise.resolve({ id: 'new', ...(args.data as object) }),
    );
    const prisma = {
      $transaction: (callback: (tx: unknown) => unknown) =>
        callback({ event: { create, findUnique: vi.fn() } }),
    } as unknown as PrismaService;
    return {
      content: new ContentService(prisma, {} as NotificationsService),
      create,
    };
  }
  const convention = {
    title: 'Holy Ghost Convention',
    date: '2026-12-14',
    times: '3 days',
    level: 'GLOBAL' as const,
  };

  it('keeps the last day of an event without times, and drops one on the same day', async () => {
    const { content, create } = service();
    await content.createEvent({ ...convention, endDate: '2026-12-16' });
    expect(create.mock.calls[0][0].data).toMatchObject({
      endDate: '2026-12-16',
      level: 'GLOBAL',
    });
    await content.createEvent({ ...convention, endDate: '2026-12-14' });
    expect(create.mock.calls[1][0].data).toMatchObject({ endDate: null });
  });

  it('works out the last day from the start time and length', async () => {
    const { content, create } = service();
    // 10pm Friday for 4 hours: ends 2am Saturday.
    await content.createEvent({
      ...convention,
      date: '2026-12-11',
      startsAt: '2026-12-11T22:00:00Z',
      startTimezone: 'Europe/London',
      durationMinutes: 240,
      endDate: null,
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      endDate: '2026-12-12',
      durationMinutes: 240,
    });
  });

  it('refuses ends before the start, very long events and repeating ones over several days', async () => {
    await expect(
      service().content.createEvent({ ...convention, endDate: '2026-12-13' }),
    ).rejects.toThrow('An event can’t end before it starts');
    await expect(
      service().content.createEvent({ ...convention, endDate: '2027-02-01' }),
    ).rejects.toThrow('An event can last 31 days at most');
    await expect(
      service().content.createEvent({
        ...convention,
        repeat: 'WEEKLY',
        endDate: '2026-12-16',
      }),
    ).rejects.toThrow('A repeating event can’t span several days');
  });
});
