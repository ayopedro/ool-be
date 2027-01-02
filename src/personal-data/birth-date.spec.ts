import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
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
    });
    expect(sealed).not.toHaveProperty('dateOfBirth');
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
