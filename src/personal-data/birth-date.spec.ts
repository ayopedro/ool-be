import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { BirthDateBackfillService } from './birth-date-backfill.service';
import {
  birthdayOf,
  openBirthDate,
  sealBirthDate,
  useBirthDateKey,
} from './birth-date';

const date = new Date('1988-02-29T00:00:00.000Z');

describe('encrypted dates of birth', () => {
  it('round-trips, keeps only the day and month readable, and never repeats', () => {
    const sealed = sealBirthDate(date);
    expect(sealed).toMatchObject({
      birthMonth: 2,
      birthDay: 29,
      dateOfBirth: null,
    });
    expect(sealed.encryptedDateOfBirth).not.toContain('1988');
    expect(sealBirthDate(date).encryptedDateOfBirth).not.toBe(
      sealed.encryptedDateOfBirth,
    );
    expect(openBirthDate(sealed.encryptedDateOfBirth)).toEqual(date);
    expect(birthdayOf(sealed)?.toISOString().slice(5, 10)).toBe('02-29');
  });

  it('clears every field for no date', () => {
    expect(sealBirthDate(null)).toEqual({
      encryptedDateOfBirth: null,
      birthMonth: null,
      birthDay: null,
      dateOfBirth: null,
    });
    expect(openBirthDate(null)).toBeNull();
  });

  it('refuses a tampered value or the wrong key', () => {
    const sealed = sealBirthDate(date).encryptedDateOfBirth!;
    const parts = sealed.split('.');
    const tampered = [
      ...parts.slice(0, 3),
      Buffer.from('1999-01-01').toString('base64'),
    ];
    expect(() => openBirthDate(tampered.join('.'))).toThrow();
    const testKey = process.env.PERSONAL_DATA_ENCRYPTION_KEY!;
    useBirthDateKey(randomBytes(32).toString('base64'));
    try {
      expect(() => openBirthDate(sealed)).toThrow();
    } finally {
      useBirthDateKey(testKey);
    }
  });
});

describe('BirthDateBackfillService', () => {
  it('encrypts plaintext dates and empties them, skipping rows changed meanwhile', async () => {
    const members = [
      { id: 'a', dateOfBirth: date },
      { id: 'b', dateOfBirth: new Date('1990-05-06T00:00:00.000Z') },
    ];
    const memberFind = vi
      .fn()
      .mockImplementation(({ skip }: { skip: number }) =>
        Promise.resolve(members.slice(skip)),
      );
    const memberUpdate = vi.fn().mockImplementation(({ where, data }) => {
      // "b" changed since it was read: the update matches nothing and it stays plaintext.
      if (where.id === 'b') return Promise.resolve({ count: 0 });
      members.splice(
        members.findIndex((row) => row.id === where.id),
        1,
      );
      expect(openBirthDate(data.encryptedDateOfBirth)).toEqual(date);
      return Promise.resolve({ count: 1 });
    });
    const prisma = {
      member: { findMany: memberFind, updateMany: memberUpdate },
      child: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn(),
      },
    } as unknown as PrismaService;
    await new BirthDateBackfillService(prisma).run();
    expect(memberUpdate).toHaveBeenCalledTimes(2);
    expect(memberUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'a', dateOfBirth: date } }),
    );
    expect(members.map((row) => row.id)).toEqual(['b']);
  });
});
