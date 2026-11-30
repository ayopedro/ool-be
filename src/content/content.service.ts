import {
  ConflictException,
  BadRequestException,
  Inject,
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
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class ContentService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Church-wide events, plus department events their department chose to share.
   * Other department events are shown on the department's wall only.
   */
  events() {
    return this.prisma.event.findMany({
      where: { OR: [{ departmentId: null }, { showOnWebsite: true }] },
      include: { department: { select: { name: true, slug: true } } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
  }

  async event(id: string) {
    const event = await this.prisma.event.findUnique({
      where: { id },
      include: { department: { select: { name: true, slug: true } } },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  createEvent(dto: CreateEventRequestDto & { departmentId?: string }) {
    const { createAnnouncement, startsAt, startTimezone, ...fields } = dto;
    const start = startsAt == null ? null : new Date(startsAt);
    validateEventStart(dto.date, start, startTimezone ?? null, startsAt);
    const data = {
      ...fields,
      startsAt: start,
      startTimezone: startTimezone ?? null,
    };
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.event.create({ data });
      const announcement = createAnnouncement
        ? await tx.announcement.create({
            data: {
              title: event.title,
              body: event.description ?? '',
              date: event.date,
              location: event.location,
              eventId: event.id,
            },
          })
        : null;
      return { event, announcement };
    });
  }

  async updateEvent(id: string, dto: UpdateEventDto) {
    const { startsAt, startTimezone, ...fields } = dto;
    if ((startsAt === undefined) !== (startTimezone === undefined)) {
      throw new BadRequestException(
        'startsAt and startTimezone must be updated together',
      );
    }
    return this.prisma.$transaction(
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
        validateEventStart(dto.date ?? current.date, start, timezone, startsAt);
        if (start?.getTime() !== current.startsAt?.getTime()) {
          await tx.eventReminder.deleteMany({ where: { eventId: id } });
        }
        return tx.event.update({
          where: { id },
          data: { ...fields, startsAt: start, startTimezone: timezone },
        });
      },
      { isolationLevel: 'Serializable' },
    );
  }

  /** Events a department has created, soonest first. */
  departmentEvents(departmentId: string) {
    const today = new Date().toISOString().slice(0, 10);
    return this.prisma.event.findMany({
      where: { departmentId, date: { gte: today } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
  }

  /** Deletes an event, but only one that belongs to this department. */
  async deleteDepartmentEvent(departmentId: string, id: string) {
    const deleted = await this.prisma.event.deleteMany({
      where: { id, departmentId },
    });
    if (!deleted.count) throw new NotFoundException('Event not found');
  }

  async updateDepartmentEvent(
    departmentId: string,
    id: string,
    dto: UpdateEventDto,
  ) {
    const owned = await this.prisma.event.findFirst({
      where: { id, departmentId },
      select: { id: true },
    });
    if (!owned) throw new NotFoundException('Event not found');
    return this.updateEvent(id, dto);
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

  drafts() {
    return this.prisma.announcement.findMany({
      where: { status: 'DRAFT' },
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

  async publish(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.announcement.updateMany({
        where: { id, status: 'DRAFT' },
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
    throw new ConflictException('Announcement is not a draft');
  }
}
