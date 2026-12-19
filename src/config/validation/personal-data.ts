import { env } from '../env';

/** Base64 of 32 bytes. */
const KEY = /^[A-Za-z0-9+/]{43}=$/;

export function personalDataConfiguration() {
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
