import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { DevotionalsService } from './devotionals.service';

const stored = {
  id: 'id',
  date: '2027-06-30',
  audience: 'ADULT' as const,
  title: 'Sample',
  memoryVerse: 'John 3:16',
  memoryVerseText: 'Sample verse',
  bibleReading: 'John 3',
  message: 'First, see Mark 2:5.\nSecond.',
  pointHeading: null,
  point: 'Sample point',
  bibleInOneYear: null,
  hymn: null,
  createdAt: new Date(0),
};

function setup() {
  const findUnique = vi.fn().mockResolvedValue(stored);
  const findFirst = vi.fn().mockResolvedValue(null);
  const findMany = vi.fn().mockResolvedValue([{ audience: 'ADULT' }]);
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const createMany = vi.fn().mockResolvedValue({ count: 2 });
  const service = new DevotionalsService({
    devotional: { findUnique, findFirst, findMany, deleteMany, createMany },
    $transaction: (work: Promise<unknown>[]) => Promise.all(work),
  } as unknown as PrismaService);
  return { service, findUnique, findFirst, deleteMany, createMany };
}

describe('DevotionalsService', () => {
  it('uses the UK day, including in summer time', async () => {
    const { service, findUnique } = setup();
    const result = await service.today(
      'ADULT',
      new Date('2027-06-29T23:30:00Z'),
    );
    expect(result.date).toBe('2027-06-30');
    expect(findUnique).toHaveBeenCalledWith({
      where: { audience_date: { audience: 'ADULT', date: '2027-06-30' } },
    });
    expect(result.devotional).toMatchObject({
      bibleReading: [{ text: 'John 3', passageId: 'JHN.3' }],
      message: [
        [
          { text: 'First, see ' },
          { text: 'Mark 2:5', passageId: 'MRK.2.5' },
          { text: '.' },
        ],
        [{ text: 'Second.' }],
      ],
      point: { heading: 'Action point', text: [{ text: 'Sample point' }] },
      bibleInOneYear: null,
      audiences: ['ADULT'],
    });
  });

  it('returns null when today has none', async () => {
    const { service, findUnique } = setup();
    findUnique.mockResolvedValue(null);
    expect((await service.today('TEEN')).devotional).toBeNull();
  });

  it('keeps later days hidden, and never links to them', async () => {
    const { service, findUnique, findFirst } = setup();
    const now = new Date('2027-06-30T12:00:00Z');
    await expect(service.byDate('2027-07-01', 'ADULT', now)).rejects.toThrow(
      /no devotional/,
    );
    await expect(service.byDate('nonsense', 'ADULT', now)).rejects.toThrow(
      /no devotional/,
    );
    expect(findUnique).not.toHaveBeenCalled();
    await service.byDate('2027-06-30', 'ADULT', now);
    expect(findFirst.mock.calls[1][0].where.date).toEqual({
      gt: '2027-06-30',
      lte: '2027-06-30',
    });
  });

  it('replaces the days in a file and reports the ones it skips', async () => {
    const { service, deleteMany, createMany } = setup();
    const file = Buffer.from(
      'date,title,memory_verse,memory_verse_text,bible_reading,message\n' +
        '2027-01-01,A,John 1:1,V,John 1,M\n2027-01-04,B,John 1:1,V,John 1,M',
    );
    expect(await service.import(file, 'TEEN')).toEqual({
      audience: 'TEEN',
      imported: 2,
      replaced: 1,
      firstDate: '2027-01-01',
      lastDate: '2027-01-04',
      missingCount: 2,
      missingDates: ['2027-01-02', '2027-01-03'],
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { audience: 'TEEN', date: { in: ['2027-01-01', '2027-01-04'] } },
    });
    expect(createMany.mock.calls[0][0].data).toHaveLength(2);
  });
});
