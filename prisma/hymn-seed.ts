import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrismaClient } from '../src/generated/prisma/client';
import { searchable, type HymnVerse, type HymnWriter } from '../src/hymns/hymn';

export interface HymnFileEntry {
  number: number;
  title: string;
  section: string;
  /** Empty when the book names no writer. */
  writers: HymnWriter[];
  /** Only written, as false, when the words may still be in copyright. */
  rightsConfirmed?: false;
  verses: HymnVerse[];
}

export function readHymns(): HymnFileEntry[] {
  return JSON.parse(
    readFileSync(join(__dirname, 'data/hymns/hymns.json'), 'utf8'),
  ) as HymnFileEntry[];
}

/**
 * Makes the stored hymns match the file. Hymns taken out of the file are
 * removed, so one that turns out to be in copyright does not linger.
 */
export async function seedHymns(prisma: PrismaClient) {
  const data = readHymns().map((hymn) => ({
    number: hymn.number,
    title: hymn.title,
    section: hymn.section,
    writers: hymn.writers.map((writer) => ({ ...writer })),
    rightsConfirmed: hymn.rightsConfirmed ?? true,
    verses: hymn.verses.map((verse) => ({ ...verse })),
    searchText: searchable(
      [hymn.title, ...hymn.verses.flatMap((verse) => verse.lines)].join(' '),
    ),
  }));
  await prisma.$transaction([
    prisma.hymn.deleteMany(),
    prisma.hymn.createMany({ data }),
  ]);
  return data.length;
}
