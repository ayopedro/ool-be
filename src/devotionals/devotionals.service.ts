import { Injectable, NotFoundException } from '@nestjs/common';
import { linkReferences } from '../bible/bible-references';
import { addDays, ukNow } from '../common/uk-time';
import { PrismaService } from '../database/prisma.service';
import type { Devotional } from '../generated/prisma/client';
import type { DevotionalAudience } from '../generated/prisma/enums';
import { parseDevotionalFile } from './devotional-csv';

@Injectable()
export class DevotionalsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Today's devotional, or null while there isn't one, so pages can offer something else. */
  async today(audience: DevotionalAudience, now = new Date()) {
    const { date } = ukNow(now);
    return { date, devotional: await this.find(date, audience, date) };
  }

  /** An earlier day's devotional. Later ones stay hidden until their day. */
  async byDate(date: string, audience: DevotionalAudience, now = new Date()) {
    const today = ukNow(now).date;
    const devotional =
      /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today
        ? await this.find(date, audience, today)
        : null;
    if (!devotional)
      throw new NotFoundException('There is no devotional for that day');
    return { date: today, devotional };
  }

  private async find(
    date: string,
    audience: DevotionalAudience,
    today: string,
  ) {
    const devotional = await this.prisma.devotional.findUnique({
      where: { audience_date: { audience, date } },
    });
    if (!devotional) return null;
    const select = { date: true } as const;
    const [previous, next, audiences] = await Promise.all([
      this.prisma.devotional.findFirst({
        where: { audience, date: { lt: date } },
        orderBy: { date: 'desc' },
        select,
      }),
      this.prisma.devotional.findFirst({
        where: { audience, date: { gt: date, lte: today } },
        orderBy: { date: 'asc' },
        select,
      }),
      this.prisma.devotional.findMany({
        where: { date },
        orderBy: { audience: 'asc' },
        select: { audience: true },
      }),
    ]);
    return {
      ...present(devotional),
      previousDate: previous?.date ?? null,
      nextDate: next?.date ?? null,
      audiences: audiences.map((item) => item.audience),
    };
  }

  /** What is stored, by year and audience, newest year first. */
  async summary() {
    const rows = await this.prisma.devotional.findMany({
      select: { date: true, audience: true },
      orderBy: [{ date: 'asc' }],
    });
    const groups = new Map<
      string,
      {
        year: number;
        audience: DevotionalAudience;
        count: number;
        firstDate: string;
        lastDate: string;
      }
    >();
    for (const { date, audience } of rows) {
      const key = `${date.slice(0, 4)}:${audience}`;
      const group = groups.get(key);
      if (group) {
        group.count++;
        group.lastDate = date;
      } else
        groups.set(key, {
          year: Number(date.slice(0, 4)),
          audience,
          count: 1,
          firstDate: date,
          lastDate: date,
        });
    }
    return [...groups.values()].sort(
      (a, b) => b.year - a.year || a.audience.localeCompare(b.audience),
    );
  }

  /** Saves every day in the file, replacing those days, or nothing if any row is wrong. */
  async import(file: Buffer, audience: DevotionalAudience) {
    const rows = parseDevotionalFile(file);
    const dates = rows.map((row) => row.date);
    const [{ count: replaced }] = await this.prisma.$transaction([
      this.prisma.devotional.deleteMany({
        where: { audience, date: { in: dates } },
      }),
      this.prisma.devotional.createMany({
        data: rows.map((row) => ({ ...row, audience })),
      }),
    ]);
    const included = new Set(dates);
    const firstDate = dates[0];
    const lastDate = dates[dates.length - 1];
    let missingCount = 0;
    const missingDates: string[] = [];
    // A mistyped year can leave a gap of centuries, so stop once there is enough to show.
    for (
      let date = firstDate;
      date < lastDate && missingCount < 1000;
      date = addDays(date, 1)
    )
      if (!included.has(date)) {
        missingCount++;
        if (missingDates.length < 10) missingDates.push(date);
      }
    return {
      audience,
      imported: rows.length,
      replaced,
      firstDate,
      lastDate,
      missingCount,
      missingDates,
    };
  }

  async removeYear(year: number, audience: DevotionalAudience) {
    const { count } = await this.prisma.devotional.deleteMany({
      where: {
        audience,
        date: { gte: `${year}-01-01`, lte: `${year}-12-31` },
      },
    });
    if (!count)
      throw new NotFoundException('There are no devotionals for that year');
    return { year, audience, removed: count };
  }
}

function present(devotional: Devotional) {
  return {
    date: devotional.date,
    audience: devotional.audience,
    title: devotional.title,
    memoryVerse: {
      reference: linkReferences(devotional.memoryVerse),
      text: devotional.memoryVerseText,
    },
    bibleReading: linkReferences(devotional.bibleReading),
    message: devotional.message
      .split('\n')
      .map((paragraph) => linkReferences(paragraph, { prose: true })),
    point: devotional.point
      ? {
          heading: devotional.pointHeading ?? 'Action point',
          text: linkReferences(devotional.point, { prose: true }),
        }
      : null,
    bibleInOneYear: devotional.bibleInOneYear
      ? linkReferences(devotional.bibleInOneYear)
      : null,
    hymn: devotional.hymn,
  };
}
