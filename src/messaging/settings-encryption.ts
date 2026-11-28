import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { AppConfig } from '../config/configuration';

export class SettingsEncryption {
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly purpose: string,
    private readonly decryptionError = `Saved ${purpose.toLowerCase()} email API key cannot be decrypted`,
  ) {}

  private key(): Buffer {
    const key = this.config.get('messaging.encryptionKey', { infer: true });
    if (!key)
      throw new ServiceUnavailableException(
        `${this.purpose} email settings encryption key is not configured`,
      );
    return Buffer.from(key, 'base64');
  }

  encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const ciphertext = Buffer.concat([
      cipher.update(value, 'utf8'),
      cipher.final(),
    ]);
    return [iv, cipher.getAuthTag(), ciphertext]
      .map((part) => part.toString('base64'))
      .join('.');
  }

  decrypt(value: string): string {
    const key = this.key();
    try {
      const [iv, tag, ciphertext] = value
        .split('.')
        .map((part) => Buffer.from(part, 'base64'));
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException(this.decryptionError);
    }
  }
}
