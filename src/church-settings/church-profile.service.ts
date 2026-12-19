import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { setEmailChurch } from '../messaging/email-church';
import type { ChurchProfileDto } from './church-profile.dto';
import { presentProfile } from './church-profile';

const ID = 'church';

/**
 * Who the church is and where and when it meets. Emails render without waiting on the database,
 * so they keep a copy, refreshed at start-up, after each change, and every few minutes (for
 * other running copies of the API).
 */
@Injectable()
export class ChurchProfileService implements OnModuleInit {
  private readonly logger = new Logger(ChurchProfileService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    await this.refreshEmails();
  }

  async get() {
    const [stored, settings] = await Promise.all([
      this.prisma.churchProfile.findUnique({ where: { id: ID } }),
      this.prisma.churchSettings.findUnique({
        where: { id: ID },
        select: { churchPhone: true },
      }),
    ]);
    return presentProfile(stored, settings?.churchPhone);
  }

  async save(dto: ChurchProfileDto) {
    const data = {
      name: dto.name,
      formalName: dto.formalName,
      venueName: dto.venueName ?? null,
      streetAddress: dto.streetAddress,
      town: dto.town,
      postcode: dto.postcode.toUpperCase(),
      email: dto.email ?? null,
      mapUrl: dto.mapUrl ?? null,
      foundedYear: dto.foundedYear ?? null,
      services: dto.services.map((service) => ({
        name: service.name,
        day: service.day,
        times: service.times.filter(Boolean),
        online: service.online,
        note: service.note ?? null,
      })),
    };
    await this.prisma.churchProfile.upsert({
      where: { id: ID },
      create: { id: ID, ...data },
      update: data,
    });
    const profile = await this.get();
    setEmailChurch(profile);
    return profile;
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async refreshEmails() {
    try {
      setEmailChurch(await this.get());
    } catch (error) {
      // Emails keep the last copy (or the defaults) until the next try.
      this.logger.warn(`Could not load the church profile: ${String(error)}`);
    }
  }
}
