import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { withoutYear } from '../members/member-birthday';
import { openBirthDate } from './birth-date';

const BATCH = 200;

/**
 * Members keep no year of birth. Turns each member's encrypted date of birth into their birthday
 * and age range, then deletes it. Children keep theirs: it places them in a class.
 */
@Injectable()
export class BirthYearRemovalService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BirthYearRemovalService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Runs before the API takes requests; a failure is retried hourly. */
  async onApplicationBootstrap() {
    try {
      await this.run();
    } catch (error) {
      this.logger.error(
        `Could not remove members' years of birth; retrying hourly: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Hourly too, for any an older instance writes meanwhile. */
  @Cron(CronExpression.EVERY_HOUR)
  async run(now = new Date()) {
    let done = 0;
    // Rows changed meanwhile are skipped and picked up next run.
    let skipped = 0;
    for (;;) {
      const rows = await this.prisma.member.findMany({
        where: { encryptedDateOfBirth: { not: null } },
        select: { id: true, encryptedDateOfBirth: true },
        orderBy: { id: 'asc' },
        take: BATCH,
        skip: skipped,
      });
      if (!rows.length) break;
      for (const { id, encryptedDateOfBirth } of rows) {
        const { count } = await this.prisma.member.updateMany({
          where: { id, encryptedDateOfBirth },
          data: {
            ...withoutYear(openBirthDate(encryptedDateOfBirth), now),
            encryptedDateOfBirth: null,
          },
        });
        if (count) done += 1;
        else skipped += 1;
      }
    }
    if (done)
      this.logger.log(
        `Removed the year of birth from ${done} members' profiles`,
      );
    return done;
  }
}
