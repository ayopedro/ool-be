import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { searchable, type HymnVerse, type HymnWriter } from './hymn';

const summary = { number: true, title: true, section: true } as const;

/** The largest number PostgreSQL can hold in an integer column. */
const MAX_NUMBER = 2_147_483_647;

@Injectable()
export class HymnsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every hymn in book order; with a search, title matches come first. */
  async list(q = '') {
    const search = searchable(q);
    // Something was typed, but nothing that could match, such as "?".
    if (q.trim() && !search) return [];
    if (!search)
      return this.prisma.hymn.findMany({
        select: summary,
        orderBy: { number: 'asc' },
      });
    if (/^\d+$/.test(search)) {
      const number = Number(search);
      if (number > MAX_NUMBER) return [];
      return this.prisma.hymn.findMany({ where: { number }, select: summary });
    }
    const hymns = await this.prisma.hymn.findMany({
      where: { searchText: { contains: search } },
      select: summary,
      orderBy: { number: 'asc' },
    });
    const inTitle = (hymn: { title: string }) =>
      searchable(hymn.title).includes(search);
    return [
      ...hymns.filter(inTitle),
      ...hymns.filter((hymn) => !inTitle(hymn)),
    ];
  }

  async byNumber(number: number) {
    const hymn =
      number > 0 && number <= MAX_NUMBER
        ? await this.prisma.hymn.findUnique({ where: { number } })
        : null;
    if (!hymn) throw new NotFoundException('Hymn not found');
    const [previous, next] = await Promise.all([
      this.prisma.hymn.findFirst({
        where: { number: { lt: number } },
        orderBy: { number: 'desc' },
        select: { number: true },
      }),
      this.prisma.hymn.findFirst({
        where: { number: { gt: number } },
        orderBy: { number: 'asc' },
        select: { number: true },
      }),
    ]);
    return {
      number: hymn.number,
      title: hymn.title,
      section: hymn.section,
      writers: hymn.writers as unknown as HymnWriter[],
      rightsConfirmed: hymn.rightsConfirmed,
      verses: hymn.verses as unknown as HymnVerse[],
      previousNumber: previous?.number ?? null,
      nextNumber: next?.number ?? null,
    };
  }
}
