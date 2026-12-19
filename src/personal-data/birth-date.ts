import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Dates of birth are stored encrypted (AES-256-GCM, PERSONAL_DATA_ENCRYPTION_KEY), so a leaked
 * database or backup doesn't reveal anyone's age. The day and month stay readable: birthday
 * lists need them, and they're what members may choose to share anyway.
 */
const VERSION = 'v1';
const PURPOSE = Buffer.from('date-of-birth');
let key: Buffer | null = null;

/** Set once at startup from the configuration (and by tests). */
export function useBirthDateKey(base64: string) {
  key = Buffer.from(base64, 'base64');
}

function currentKey() {
  if (!key) throw new Error('PERSONAL_DATA_ENCRYPTION_KEY is not configured');
  return key;
}

export type SealedBirthDate = {
  encryptedDateOfBirth: string | null;
  birthMonth: number | null;
  birthDay: number | null;
  dateOfBirth: null;
};

/** What to write for a date of birth. Also empties the legacy plaintext column. */
export function sealBirthDate(date: Date | null): SealedBirthDate {
  if (!date)
    return {
      encryptedDateOfBirth: null,
      birthMonth: null,
      birthDay: null,
      dateOfBirth: null,
    };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', currentKey(), iv);
  cipher.setAAD(PURPOSE);
  const text = date.toISOString().slice(0, 10);
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return {
    encryptedDateOfBirth: [VERSION, iv, cipher.getAuthTag(), sealed]
      .map((part) =>
        typeof part === 'string' ? part : part.toString('base64'),
      )
      .join('.'),
    birthMonth: date.getUTCMonth() + 1,
    birthDay: date.getUTCDate(),
    dateOfBirth: null,
  };
}

/** The stored date of birth, or null when none is saved. */
export function openBirthDate(encrypted: string | null): Date | null {
  if (!encrypted) return null;
  const [version, iv, tag, sealed] = encrypted.split('.');
  if (version !== VERSION || !iv || !tag || !sealed)
    throw new Error('Unreadable encrypted date of birth');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    currentKey(),
    Buffer.from(iv, 'base64'),
  );
  decipher.setAAD(PURPOSE);
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const text = Buffer.concat([
    decipher.update(Buffer.from(sealed, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return new Date(`${text}T00:00:00.000Z`);
}

/**
 * A birthday without its year, for birthday lists: the day and month in the year 2000, a leap
 * year so 29 February works. Anything reading it must ignore the year.
 */
export function birthdayOf(row: {
  birthMonth: number | null;
  birthDay: number | null;
}): Date | null {
  return row.birthMonth && row.birthDay
    ? new Date(Date.UTC(2000, row.birthMonth - 1, row.birthDay))
    : null;
}
