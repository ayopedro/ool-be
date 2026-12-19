import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { sealBirthDate } from './birth-date';

const BATCH = 200;

/** Encrypts plaintext dates of birth at startup, and hourly for any an older instance writes. */
@Injectable()
export class BirthDateBackfillService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BirthDateBackfillService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Runs before the API takes requests; a failure is retried hourly. */
  async onApplicationBootstrap() {
    try {
      await this.run();
    } catch (error) {
      this.logger.error(
        `Could not encrypt dates of birth; retrying hourly: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async run() {
    const members = await this.encrypt(
      (skip) =>
        this.prisma.member.findMany({
          where: { dateOfBirth: { not: null } },
          select: { id: true, dateOfBirth: true },
          orderBy: { id: 'asc' },
          take: BATCH,
          skip,
        }),
      (id, dateOfBirth) =>
        this.prisma.member.updateMany({
          where: { id, dateOfBirth },
          data: sealBirthDate(dateOfBirth),
        }),
    );
    const children = await this.encrypt(
      (skip) =>
        this.prisma.child.findMany({
          where: { dateOfBirth: { not: null } },
          select: { id: true, dateOfBirth: true },
          orderBy: { id: 'asc' },
          take: BATCH,
          skip,
        }),
      (id, dateOfBirth) =>
        this.prisma.child.updateMany({
          where: { id, dateOfBirth },
          data: sealBirthDate(dateOfBirth),
        }),
    );
    if (members || children)
      this.logger.log(
        `Encrypted ${members} members' and ${children} children's dates of birth`,
      );
  }

  private async encrypt(
    load: (skip: number) => Promise<{ id: string; dateOfBirth: Date | null }[]>,
    save: (id: string, dateOfBirth: Date) => Promise<{ count: number }>,
  ) {
    let done = 0;
    // Rows changed meanwhile are skipped and picked up next run.
    let skipped = 0;
    for (;;) {
      const rows = await load(skipped);
      if (!rows.length) return done;
      for (const row of rows) {
        if (!row.dateOfBirth) continue;
        const { count } = await save(row.id, row.dateOfBirth);
        if (count) done += 1;
        else skipped += 1;
      }
    }
  }
}
