import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import type { AuthEmailSettingsDto } from './auth-email-settings.dto';

export class AuthEmailSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  private key(): Buffer {
    const key = this.config.get('messaging.encryptionKey', { infer: true });
    if (!key)
      throw new ServiceUnavailableException(
        'Authentication email settings encryption key is not configured',
      );
    return Buffer.from(key, 'base64');
  }

  private encrypt(password: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const ciphertext = Buffer.concat([
      cipher.update(password, 'utf8'),
      cipher.final(),
    ]);
    return [iv, cipher.getAuthTag(), ciphertext]
      .map((part) => part.toString('base64'))
      .join('.');
  }

  private decrypt(encrypted: string): string {
    const key = this.key();
    try {
      const [iv, tag, ciphertext] = encrypted
        .split('.')
        .map((part) => Buffer.from(part, 'base64'));
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException(
        'Saved Resend API key cannot be decrypted',
      );
    }
  }

  async read() {
    const saved = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (saved) {
      return {
        source: saved.encryptedApiKey
          ? ('saved' as const)
          : ('reconfiguration_required' as const),
        from: saved.from,
        apiKeyConfigured: !!saved.encryptedApiKey,
      };
    }
    const messaging = this.config.get('messaging', { infer: true });
    return {
      source: messaging.resendApiKey
        ? ('environment' as const)
        : ('none' as const),
      from: messaging.resendApiKey ? messaging.from : null,
      apiKeyConfigured: !!messaging.resendApiKey,
    };
  }

  async save(dto: AuthEmailSettingsDto) {
    const existing = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (!dto.apiKey && !existing?.encryptedApiKey) {
      throw new BadRequestException(
        'Resend API key is required for the first save or SMTP reconfiguration',
      );
    }
    if (!dto.apiKey && existing?.encryptedApiKey)
      this.decrypt(existing.encryptedApiKey);
    const encryptedApiKey = dto.apiKey ? this.encrypt(dto.apiKey) : undefined;
    const data = {
      from: dto.from,
    };
    await this.prisma.authEmailSettings.upsert({
      where: { id: 'auth' },
      create: {
        id: 'auth',
        ...data,
        encryptedApiKey,
      },
      update: { ...data, ...(encryptedApiKey && { encryptedApiKey }) },
    });
    return this.read();
  }

  async resolve() {
    const saved = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (saved) {
      if (!saved.encryptedApiKey) {
        throw new ServiceUnavailableException(
          'Authentication email settings require Resend reconfiguration',
        );
      }
      return {
        from: saved.from,
        apiKey: this.decrypt(saved.encryptedApiKey),
      };
    }
    const messaging = this.config.get('messaging', { infer: true });
    if (!messaging.resendApiKey)
      throw new ServiceUnavailableException(
        'Resend authentication email settings are not configured',
      );
    return { from: messaging.from, apiKey: messaging.resendApiKey };
  }
}
