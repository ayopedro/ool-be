import {
  ConflictException,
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

@Injectable()
export class ContentService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  events() {
    return this.prisma.event.findMany({
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
  }

  async event(id: string) {
    const event = await this.prisma.event.findUnique({ where: { id } });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  createEvent(dto: CreateEventRequestDto) {
    const { createAnnouncement, ...data } = dto;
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

  async updateEvent(id: string, data: UpdateEventDto) {
    const result = await this.prisma.event.updateMany({ where: { id }, data });
    if (!result.count) throw new NotFoundException('Event not found');
    return this.event(id);
  }

  announcements() {
    return this.prisma.announcement.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
    const result = await this.prisma.announcement.updateMany({
      where: { id, status: 'DRAFT' },
      data: { status: 'PUBLISHED' },
    });
    if (!result.count) return this.draftUnavailable(id);
    return this.prisma.announcement.findUniqueOrThrow({ where: { id } });
  }

  private async draftUnavailable(id: string): Promise<never> {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id },
    });
    if (!announcement) throw new NotFoundException('Announcement not found');
    throw new ConflictException('Announcement is not a draft');
  }
}
