import {
  ConflictException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import {
  CreateAnnouncementDto,
  CreateEventRequestDto,
  UpdateAnnouncementDto,
  UpdateEventDto,
} from './content.dto';
import { validateEventStart } from './event-start';
import {
  daysBetween,
  nextOccurrence,
  occurrences,
  stillOn,
  withReplacements,
} from '../calendar/recurrence';
import type {
  AnnouncementStatus,
  Event,
  EventStatus,
  Prisma,
} from '../generated/prisma/client';

/** Who created an event: shown as "Hosted by" on the website. */
const HOST = {
  department: { select: { name: true, slug: true } },
  group: { select: { name: true, slug: true, isPrivate: true } },
  replaces: { select: { id: true, title: true } },
  replacements: { where: { status: 'PUBLISHED' }, select: { date: true } },
} as const;

/** A department's or a group's own events. */
export type EventScope = { departmentId: string } | { groupId: string };

const today = () => new Date().toISOString().slice(0, 10);

/** Adds the next date a repeating event happens on (its own date for one-off events). */
function withNextDate<T extends Event & { replacements?: { date: string }[] }>(
  event: T,
) {
  return {
    ...event,
    nextDate: event.repeat
      ? nextOccurrence(withReplacements(event), today())
      : event.date,
  };
}

/** Keeps repeat settings consistent: a one-off event has no end date or skipped dates. */
function repeatFields(
  date: string,
  repeat: Event['repeat'],
  repeatUntil: string | null | undefined,
  skipDates: string[] | undefined,
) {
  if (!repeat) return { repeat: null, repeatUntil: null, skipDates: [] };
  if (repeatUntil && repeatUntil < date)
    throw new BadRequestException(
      'A repeating event must end on or after its first date',
    );
  return {
    repeat,
    repeatUntil: repeatUntil ?? null,
    skipDates: [...new Set(skipDates ?? [])].sort(),
  };
}
/** The longest a single event can run: a month. */
const MAX_SPAN_DAYS = 31;

/** The local date (YYYY-MM-DD) of an instant in a timezone. */
function localDay(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * Keeps an event's span consistent. A timed event with a length ends when that length runs
 * out, so its last day is worked out from it; otherwise the last day is the one given.
 * Repeating events last a day at most.
 */
function spanFields(event: {
  date: string;
  repeat: Event['repeat'];
  start: Date | null;
  timezone: string | null;
  durationMinutes: number | null;
  endDate: string | null;
}) {
  const { date, repeat, start, timezone, durationMinutes } = event;
  if (repeat) {
    if (event.endDate && event.endDate > date)
      throw new BadRequestException(
        'A repeating event can’t span several days',
      );
    if (durationMinutes && durationMinutes > 1440)
      throw new BadRequestException(
        'A repeating event can’t last longer than a day',
      );
    return { endDate: null, durationMinutes };
  }
  let endDate = event.endDate;
  if (start && timezone && durationMinutes)
    endDate = localDay(
      new Date(start.getTime() + durationMinutes * 60_000),
      timezone,
    );
  if (endDate && endDate < date)
    throw new BadRequestException('An event can’t end before it starts');
  if (endDate && daysBetween(date, endDate) > MAX_SPAN_DAYS)
    throw new BadRequestException(
      `An event can last ${MAX_SPAN_DAYS} days at most`,
    );
  return {
    endDate: endDate && endDate > date ? endDate : null,
    durationMinutes,
  };
}

import { NotificationsService } from '../notifications/notifications.service';
import { retryOnConflict } from '../database/retry-on-conflict';

/**
 * Checks a special event can replace a regular one: it happens once, the regular event is a
 * repeating church-wide event, and it actually happens on that date.
 */
async function checkReplacement(
  tx: Prisma.TransactionClient,
  replacesEventId: string | null,
  event: { id?: string; date: string; repeat: Event['repeat'] },
) {
  if (!replacesEventId) return null;
  if (event.repeat)
    throw new BadRequestException(
      'Only a one-off event can replace a regular event',
    );
  if (replacesEventId === event.id)
    throw new BadRequestException('An event cannot replace itself');
  const regular = await tx.event.findUnique({ where: { id: replacesEventId } });
  if (!regular?.repeat || regular.departmentId || regular.groupId)
    throw new BadRequestException('Choose a regular church event to replace');
  if (!occurrences(regular, event.date, event.date).length)
    throw new BadRequestException(
      `${regular.title} doesn’t happen on this date`,
    );
  return replacesEventId;
}

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Church-wide events, plus department and group events their hosts chose to share.
   * Other department and group events are shown on their own pages only.
   */
  async events() {
    const events = await this.prisma.event.findMany({
      where: {
        status: 'PUBLISHED',
        OR: [
          { departmentId: null, groupId: null },
          { showOnWebsite: true, department: { archived: false } },
          {
            showOnWebsite: true,
            group: { archivedAt: null, isPrivate: false },
          },
        ],
      },
      include: HOST,
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    return events.map(withNextDate);
  }

  async event(id: string) {
    const event = await this.prisma.event.findUnique({
      where: { id },
      include: HOST,
    });
    if (!event || event.status !== 'PUBLISHED' || event.group?.isPrivate)
      throw new NotFoundException('Event not found');
    return withNextDate(event);
  }

  /** Church-wide events that are not public yet: waiting for approval or sent back. */
  pendingEvents() {
    return this.prisma.event.findMany({
      where: {
        status: { in: ['DRAFT', 'PENDING_APPROVAL'] },
        departmentId: null,
        groupId: null,
      },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
  }

  /** Moves an event between statuses, but only from one of the allowed ones. */
  async moveEvent(id: string, from: EventStatus[], to: EventStatus) {
    const result = await this.prisma.event.updateMany({
      where: { id, status: { in: from } },
      data: { status: to },
    });
    if (!result.count) {
      const exists = await this.prisma.event.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!exists) throw new NotFoundException('Event not found');
      throw new ConflictException(`Event is not ${from.join(' or ')}`);
    }
    return this.prisma.event.findUniqueOrThrow({ where: { id } });
  }

  async createEvent(
    dto: CreateEventRequestDto & { departmentId?: string; groupId?: string },
    status: EventStatus = 'PUBLISHED',
  ) {
    const {
      createAnnouncement,
      startsAt,
      startTimezone,
      repeat,
      repeatUntil,
      skipDates,
      replacesEventId,
      endDate,
      durationMinutes,
      ...fields
    } = dto;
    const start = startsAt == null ? null : new Date(startsAt);
    validateEventStart(dto.date, start, startTimezone ?? null, startsAt);
    const repeating = repeatFields(
      dto.date,
      repeat ?? null,
      repeatUntil,
      skipDates,
    );
    const data = {
      ...fields,
      status,
      ...repeating,
      ...spanFields({
        date: dto.date,
        repeat: repeating.repeat,
        start,
        timezone: startTimezone ?? null,
        durationMinutes: durationMinutes ?? null,
        endDate: endDate ?? null,
      }),
      startsAt: start,
      startTimezone: startTimezone ?? null,
    };
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.event.create({
        data: {
          ...data,
          replacesEventId: await checkReplacement(tx, replacesEventId ?? null, {
            date: dto.date,
            repeat: data.repeat,
          }),
        },
      });
      const announcement = createAnnouncement
        ? await tx.announcement.create({
            data: {
              title: event.title,
              body: event.description ?? '',
              date: event.date,
              location: event.location,
              imageUrl: event.imageUrl,
              imageAlt: event.imageAlt,
              eventId: event.id,
            },
          })
        : null;
      return { event, announcement };
    });
  }

  async updateEvent(id: string, dto: UpdateEventDto) {
    const {
      startsAt,
      startTimezone,
      repeat,
      repeatUntil,
      skipDates,
      replacesEventId,
      endDate,
      durationMinutes,
      ...fields
    } = dto;
    if ((startsAt === undefined) !== (startTimezone === undefined)) {
      throw new BadRequestException(
        'startsAt and startTimezone must be updated together',
      );
    }
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "events" WHERE "id" = ${id} FOR UPDATE`;
          const current = await tx.event.findUnique({ where: { id } });
          if (!current) throw new NotFoundException('Event not found');
          const start =
            startsAt === undefined
              ? current.startsAt
              : startsAt === null
                ? null
                : new Date(startsAt);
          const timezone =
            startTimezone === undefined ? current.startTimezone : startTimezone;
          validateEventStart(
            dto.date ?? current.date,
            start,
            timezone,
            startsAt,
          );
          if (start?.getTime() !== current.startsAt?.getTime()) {
            await tx.eventReminder.deleteMany({ where: { eventId: id } });
          }
          const repeating = repeatFields(
            dto.date ?? current.date,
            repeat === undefined ? current.repeat : repeat,
            repeatUntil === undefined ? current.repeatUntil : repeatUntil,
            skipDates === undefined ? current.skipDates : skipDates,
          );
          const replaces = await checkReplacement(
            tx,
            replacesEventId === undefined
              ? repeating.repeat
                ? null
                : current.replacesEventId
              : replacesEventId,
            { id, date: dto.date ?? current.date, repeat: repeating.repeat },
          );
          return tx.event.update({
            where: { id },
            data: {
              ...fields,
              ...repeating,
              ...spanFields({
                date: dto.date ?? current.date,
                repeat: repeating.repeat,
                start,
                timezone,
                durationMinutes:
                  durationMinutes === undefined
                    ? current.durationMinutes
                    : durationMinutes,
                endDate: endDate === undefined ? current.endDate : endDate,
              }),
              replacesEventId: replaces,
              startsAt: start,
              startTimezone: timezone,
            },
          });
        },
        { isolationLevel: 'Serializable' },
      ),
    );
  }

  /** A department's or group's upcoming events (and repeating ones still running), soonest first. */
  async scopedEvents(scope: EventScope) {
    const from = today();
    const events = await this.prisma.event.findMany({
      where: {
        ...scope,
        OR: stillOn(from),
      },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    return events
      .map(withNextDate)
      .filter((event) => event.nextDate)
      .sort((a, b) =>
        (a.nextDate as string).localeCompare(b.nextDate as string),
      );
  }

  /** Creates an event for a department or group and returns it. */
  async createScopedEvent(scope: EventScope, dto: CreateEventRequestDto) {
    // Department and group events don't replace church services.
    const { event } = await this.createEvent({
      ...dto,
      ...scope,
      createAnnouncement: false,
      replacesEventId: null,
      // Our own departments and groups: always a parish event.
      level: 'PARISH',
    });
    return withNextDate(event);
  }

  /** Deletes an event, but only one that belongs to this department or group. */
  async deleteScopedEvent(scope: EventScope, id: string) {
    const deleted = await this.prisma.event.deleteMany({
      where: { id, ...scope },
    });
    if (!deleted.count) throw new NotFoundException('Event not found');
  }

  async updateScopedEvent(scope: EventScope, id: string, dto: UpdateEventDto) {
    const owned = await this.prisma.event.findFirst({
      where: { id, ...scope },
      select: { id: true },
    });
    if (!owned) throw new NotFoundException('Event not found');
    return withNextDate(
      await this.updateEvent(id, {
        ...dto,
        replacesEventId: undefined,
        level: undefined,
      }),
    );
  }

  announcements() {
    return this.prisma.announcement.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [
        { publishedAt: { sort: 'desc', nulls: 'last' } },
        { id: 'desc' },
      ],
    });
  }

  /** Drafts and announcements waiting for approval. */
  drafts() {
    return this.prisma.announcement.findMany({
      where: { status: { in: ['DRAFT', 'PENDING_APPROVAL'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  createAnnouncement(data: CreateAnnouncementDto) {
    return this.prisma.announcement.create({ data });
  }

  async updateAnnouncement(id: string, data: UpdateAnnouncementDto) {
    const result = await this.prisma.announcement.updateMany({
      where: { id, status: 'DRAFT' },
      data,
    });
    if (!result.count) return this.draftUnavailable(id);
    return this.prisma.announcement.findUniqueOrThrow({ where: { id } });
  }

  /** A draft goes to the approval queue. */
  async submit(id: string) {
    return this.moveAnnouncement(id, ['DRAFT'], 'PENDING_APPROVAL');
  }

  /** Sends a pending announcement back to its author as a draft. */
  async reject(id: string) {
    return this.moveAnnouncement(id, ['PENDING_APPROVAL'], 'DRAFT');
  }

  private async moveAnnouncement(
    id: string,
    from: AnnouncementStatus[],
    to: AnnouncementStatus,
  ) {
    const result = await this.prisma.announcement.updateMany({
      where: { id, status: { in: from } },
      data: { status: to },
    });
    if (!result.count) return this.draftUnavailable(id);
    return this.prisma.announcement.findUniqueOrThrow({ where: { id } });
  }

  /** Publishes a draft or pending announcement (approving it, when pending). */
  async publish(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.announcement.updateMany({
        where: { id, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
      });
      if (!result.count) return this.draftUnavailable(id, tx);
      const announcement = await tx.announcement.findUniqueOrThrow({
        where: { id },
      });
      await this.notifications.announcementPublished(tx, announcement);
      return announcement;
    });
  }

  async deleteAnnouncement(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.announcement.deleteMany({ where: { id } });
      if (!result.count) throw new NotFoundException('Announcement not found');
      await tx.notification.deleteMany({
        where: { targetKind: 'ANNOUNCEMENT', targetId: id },
      });
    });
  }

  private async draftUnavailable(
    id: string,
    db: Pick<PrismaService, 'announcement'> = this.prisma,
  ): Promise<never> {
    const announcement = await db.announcement.findUnique({
      where: { id },
    });
    if (!announcement) throw new NotFoundException('Announcement not found');
    throw new ConflictException('Announcement is not awaiting this change');
  }
}
