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
        'SMTP settings encryption key is not configured',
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
        'Saved SMTP credentials cannot be decrypted',
      );
    }
  }

  async read() {
    const saved = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (saved) {
      return {
        source: 'saved' as const,
        from: saved.from,
        host: saved.host,
        port: saved.port,
        secure: saved.secure,
        username: this.decrypt(saved.encryptedUsername),
        passwordConfigured: true,
      };
    }
    const messaging = this.config.get('messaging', { infer: true });
    const smtp = messaging.smtp;
    return {
      source: smtp ? ('environment' as const) : ('none' as const),
      from: smtp ? messaging.from : null,
      host: smtp?.host ?? null,
      port: smtp?.port ?? null,
      secure: smtp?.secure ?? null,
      username: smtp?.user ?? null,
      passwordConfigured: !!smtp,
    };
  }

  async save(dto: AuthEmailSettingsDto) {
    const existing = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (!dto.password && !existing) {
      throw new BadRequestException(
        'SMTP password is required for the first save',
      );
    }
    if (!dto.password && existing) this.decrypt(existing.encryptedPassword);
    const encryptedPassword = dto.password
      ? this.encrypt(dto.password)
      : undefined;
    const data = {
      from: dto.from,
      host: dto.host,
      port: dto.port,
      secure: dto.secure,
      encryptedUsername: this.encrypt(dto.username),
    };
    await this.prisma.authEmailSettings.upsert({
      where: { id: 'auth' },
      create: {
        id: 'auth',
        ...data,
        encryptedPassword: encryptedPassword ?? existing!.encryptedPassword,
      },
      update: { ...data, ...(encryptedPassword && { encryptedPassword }) },
    });
    return this.read();
  }

  async resolve() {
    const saved = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (saved) {
      return {
        from: saved.from,
        host: saved.host,
        port: saved.port,
        secure: saved.secure,
        user: this.decrypt(saved.encryptedUsername),
        password: this.decrypt(saved.encryptedPassword),
      };
    }
    const messaging = this.config.get('messaging', { infer: true });
    if (!messaging.smtp)
      throw new ServiceUnavailableException(
        'SMTP authentication email settings are not configured',
      );
    return { from: messaging.from, ...messaging.smtp };
  }
}
