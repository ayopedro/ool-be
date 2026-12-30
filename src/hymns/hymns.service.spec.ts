import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { searchable } from './hymn';
import { HymnsService } from './hymns.service';

function setup(found: { number: number; title: string }[] = []) {
  const findMany = vi.fn().mockResolvedValue(found);
  const findUnique = vi.fn().mockResolvedValue(null);
  const findFirst = vi.fn().mockResolvedValue(null);
  const service = new HymnsService({
    hymn: { findMany, findUnique, findFirst },
  } as unknown as PrismaService);
  return { service, findMany, findUnique, findFirst };
}

describe('searchable', () => {
  it('ignores case, accents, punctuation and either kind of apostrophe', () => {
    expect(searchable('  Rést — “o’er” the hills! ')).toBe(
      'rest oer the hills',
    );
    expect(searchable("o'er")).toBe(searchable('o’er'));
  });
});

describe('HymnsService', () => {
  it('puts title matches before matches in the verses', async () => {
    const { service } = setup([
      { number: 1, title: 'First' },
      { number: 2, title: 'A sample title' },
    ]);
    const result = await service.list('Sample');
    expect(result.map((hymn) => hymn.number)).toEqual([2, 1]);
  });

  it('looks up a number exactly', async () => {
    const { service, findMany } = setup();
    await service.list(' 12 ');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { number: 12 } }),
    );
  });

  it('finds nothing for punctuation or an impossible number', async () => {
    const { service, findMany } = setup();
    expect(await service.list('?!')).toEqual([]);
    expect(await service.list('99999999999')).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('lists every hymn when the search is blank', async () => {
    const { service, findMany } = setup();
    await service.list('  ');
    expect(findMany.mock.calls[0][0]).not.toHaveProperty('where');
  });

  it('gives the hymns either side, skipping missing numbers', async () => {
    const { service, findUnique, findFirst } = setup();
    findUnique.mockResolvedValue({
      number: 5,
      title: 'Sample',
      section: 'Songs of praise',
      writers: [],
      rightsConfirmed: false,
      verses: [],
      searchText: 'sample',
    });
    findFirst.mockResolvedValueOnce({ number: 3 }).mockResolvedValueOnce(null);
    const hymn = await service.byNumber(5);
    expect(hymn).toMatchObject({
      previousNumber: 3,
      nextNumber: null,
      rightsConfirmed: false,
    });
    expect(hymn).not.toHaveProperty('searchText');
  });

  it.each([0, -1, 7, 99999999999])('has no hymn %i', async (number) => {
    const { service } = setup();
    await expect(service.byNumber(number)).rejects.toThrow('Hymn not found');
  });
});
