import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration';
import type { PrismaService } from '../database/prisma.service';
import { AuthEmailSettingsService } from './auth-email-settings.service';

describe('authentication email settings', () => {
  const environment = {
    from: 'developer@example.test',
    smtp: {
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      user: 'developer',
      password: 'developer-secret',
    },
    encryptionKey: Buffer.alloc(32, 1).toString('base64'),
  };
  const config = new ConfigService({ messaging: environment }) as ConfigService<
    AppConfig,
    true
  >;
  let saved: Record<string, unknown> | null;
  const prisma = {
    authEmailSettings: {
      findUnique: vi.fn(async () => saved),
      upsert: vi.fn(async ({ create, update }) => {
        saved = saved ? { ...saved, ...update } : create;
        return saved;
      }),
    },
  };
  const service = new AuthEmailSettingsService(
    prisma as unknown as PrismaService,
    config,
  );
  const dto = {
    from: 'admin@example.test',
    host: 'smtp.admin.test',
    port: 465,
    secure: true,
    username: 'smtp-user',
    password: 'admin-secret',
  };

  beforeEach(() => {
    saved = null;
    vi.clearAllMocks();
  });

  it('encrypts credentials, preserves a saved password, and uses saved settings across instances', async () => {
    expect(await service.read()).toEqual({
      source: 'environment',
      from: environment.from,
      host: environment.smtp.host,
      port: environment.smtp.port,
      secure: environment.smtp.secure,
      username: environment.smtp.user,
      passwordConfigured: true,
    });
    expect(await service.resolve()).toEqual({
      from: environment.from,
      ...environment.smtp,
    });
    const result = await service.save(dto);
    expect(result).toEqual({
      source: 'saved',
      from: dto.from,
      host: dto.host,
      port: dto.port,
      secure: dto.secure,
      username: dto.username,
      passwordConfigured: true,
    });
    expect(JSON.stringify(saved)).not.toContain(dto.password);
    expect(JSON.stringify(saved)).not.toContain(dto.username);
    expect(JSON.stringify(result)).not.toContain(dto.password);
    const secondInstance = new AuthEmailSettingsService(
      prisma as unknown as PrismaService,
      config,
    );
    expect(await secondInstance.resolve()).toEqual({
      from: dto.from,
      host: dto.host,
      port: dto.port,
      secure: dto.secure,
      user: dto.username,
      password: dto.password,
    });
    await secondInstance.save({
      ...dto,
      host: 'new.example.test',
      password: undefined,
    });
    expect(await service.resolve()).toMatchObject({
      host: 'new.example.test',
      password: dto.password,
    });
  });

  it('requires a new password on first save, even when environment credentials exist', async () => {
    await expect(
      service.save({ ...dto, password: undefined }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.authEmailSettings.upsert).not.toHaveBeenCalled();
  });

  it('never falls back to environment credentials when the saved password cannot be decrypted', async () => {
    await service.save(dto);
    const wrongKey = new ConfigService({
      messaging: {
        ...environment,
        encryptionKey: Buffer.alloc(32, 2).toString('base64'),
      },
    }) as ConfigService<AppConfig, true>;
    const other = new AuthEmailSettingsService(
      prisma as unknown as PrismaService,
      wrongKey,
    );
    await expect(other.resolve()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(
      other.save({ ...dto, password: undefined }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('reports absent settings and encryption key explicitly', async () => {
    const empty = new ConfigService({
      messaging: { ...environment, smtp: null, encryptionKey: '' },
    }) as ConfigService<AppConfig, true>;
    const other = new AuthEmailSettingsService(
      prisma as unknown as PrismaService,
      empty,
    );
    expect(await other.read()).toMatchObject({
      source: 'none',
      passwordConfigured: false,
      host: null,
    });
    await expect(other.resolve()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(other.save(dto)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
