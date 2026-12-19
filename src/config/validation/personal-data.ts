import { env } from '../env';

/** Base64 for 32 random bytes, as `openssl rand -base64 32` prints. */
const KEY = /^[A-Za-z0-9+/]{43}=$/;

export function personalDataConfiguration() {
  // Encrypts dates of birth. Required: the API can't read or save them without it, and changing
  // it makes saved ones unreadable.
  const encryptionKey = env.require('PERSONAL_DATA_ENCRYPTION_KEY');
  if (
    !KEY.test(encryptionKey) ||
    Buffer.from(encryptionKey, 'base64').length !== 32
  )
    throw new Error(
      'PERSONAL_DATA_ENCRYPTION_KEY must be a base64-encoded 32-byte key (openssl rand -base64 32)',
    );
  return { encryptionKey };
}
