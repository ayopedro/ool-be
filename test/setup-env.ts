import { useBirthDateKey } from '../src/personal-data/birth-date';
process.env.RESEND_API_KEY = 'test-resend-key';
// A fixed test key for dates of birth (never used outside tests).
process.env.PERSONAL_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString(
  'base64',
);
useBirthDateKey(process.env.PERSONAL_DATA_ENCRYPTION_KEY);
