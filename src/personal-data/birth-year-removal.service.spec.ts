import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { sealBirthDate } from './birth-date';
import { BirthYearRemovalService } from './birth-year-removal.service';

describe('BirthYearRemovalService', () => {
  it("turns members' encrypted dates into a birthday and age range, skipping rows changed meanwhile", async () => {
    const now = new Date('2027-01-03T09:00:00Z');
    const rows = [
      {
        id: 'a',
        encryptedDateOfBirth: sealBirthDate(new Date('1990-01-02T00:00:00Z'))
          .encryptedDateOfBirth,
      },
      {
        id: 'b',
        encryptedDateOfBirth: sealBirthDate(new Date('2000-05-06T00:00:00Z'))
          .encryptedDateOfBirth,
      },
    ];
    const findMany = vi
      .fn()
      .mockImplementation(({ skip }: { skip: number }) =>
        Promise.resolve(rows.slice(skip)),
      );
    const updateMany = vi.fn().mockImplementation(({ where }) => {
      // "b" changed since it was read: nothing matches and it waits for the next run.
      if (where.id === 'b') return Promise.resolve({ count: 0 });
      rows.splice(
        rows.findIndex((row) => row.id === where.id),
        1,
      );
      return Promise.resolve({ count: 1 });
    });
    const prisma = {
      member: { findMany, updateMany },
      child: { findMany: vi.fn().mockResolvedValue([]), updateMany },
    } as unknown as PrismaService;
    await expect(new BirthYearRemovalService(prisma).run(now)).resolves.toBe(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'a', encryptedDateOfBirth: expect.any(String) },
      data: {
        birthMonth: 1,
        birthDay: 2,
        ageBand: 'AGE_35_44',
        ageBandSetOn: new Date('2027-01-03T00:00:00Z'),
        encryptedDateOfBirth: null,
      },
    });
    expect(rows.map((row) => row.id)).toEqual(['b']);
  });

  it("turns children's encrypted dates into a birthday and a range that moves on as it would have", async () => {
    const now = new Date('2027-01-03T09:00:00Z');
    let rows = [
      {
        id: 'c',
        encryptedDateOfBirth: sealBirthDate(new Date('2014-03-04T00:00:00Z'))
          .encryptedDateOfBirth,
      },
    ];
    const updateMany = vi.fn().mockImplementation(() => {
      rows = [];
      return Promise.resolve({ count: 1 });
    });
    const prisma = {
      member: { findMany: vi.fn().mockResolvedValue([]), updateMany },
      child: {
        findMany: vi.fn().mockImplementation(() => Promise.resolve(rows)),
        updateMany,
      },
    } as unknown as PrismaService;
    await expect(new BirthYearRemovalService(prisma).run(now)).resolves.toBe(1);
    // 12 now: 11–14, which stands for 13, so dated a year ahead.
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'c', encryptedDateOfBirth: expect.any(String) },
      data: {
        birthMonth: 3,
        birthDay: 4,
        ageBand: 'AGE_11_14',
        ageBandSetOn: new Date('2028-01-03T00:00:00Z'),
        encryptedDateOfBirth: null,
      },
    });
  });
});
