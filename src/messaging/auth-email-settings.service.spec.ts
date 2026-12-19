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
    resendApiKey: 'environment-key',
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
  const dto = { from: 'admin@example.test', apiKey: 'admin-secret' };

  beforeEach(() => {
    saved = null;
    vi.clearAllMocks();
  });

  it('encrypts the key, preserves it on updates, and prioritizes saved settings', async () => {
    expect(await service.read()).toMatchObject({
      source: 'environment',
      from: environment.from,
      apiKeyConfigured: true,
    });
    expect(await service.resolve()).toMatchObject({
      from: environment.from,
      apiKey: environment.resendApiKey,
    });
    expect(await service.save(dto)).toMatchObject({
      source: 'saved',
      from: dto.from,
      apiKeyConfigured: true,
    });
    expect(JSON.stringify(saved)).not.toContain(dto.apiKey);
    await service.save({ from: 'new@example.test' });
    expect(await service.resolve()).toMatchObject({
      from: 'new@example.test',
      apiKey: dto.apiKey,
    });
  });

  it('requires an explicit key even when environment credentials exist', async () => {
    await expect(service.save({ from: dto.from })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.authEmailSettings.upsert).not.toHaveBeenCalled();
  });

  it('blocks legacy settings without falling back and preserves old encrypted credentials on reconfiguration', async () => {
    saved = {
      id: 'auth',
      from: 'old@example.test',
      encryptedUsername: 'old-user',
      encryptedPassword: 'old-password',
      encryptedApiKey: null,
    };
    expect(await service.read()).toMatchObject({
      source: 'reconfiguration_required',
      from: 'old@example.test',
      apiKeyConfigured: false,
    });
    await expect(service.resolve()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(service.save({ from: dto.from })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await service.save(dto);
    expect(saved).toMatchObject({
      encryptedUsername: 'old-user',
      encryptedPassword: 'old-password',
    });
    expect(await service.resolve()).toMatchObject(dto);
  });

  it('never falls back when a saved key cannot be decrypted', async () => {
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
    await expect(other.save({ from: dto.from })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('does not silently reactivate legacy SMTP credentials', async () => {
    saved = {
      id: 'auth',
      provider: 'resend',
      from: 'old@example.test',
      host: 'old.example.test',
      port: 587,
      secure: false,
      encryptedUsername: 'legacy-user',
      encryptedPassword: 'legacy-password',
      encryptedApiKey: null,
    };
    const smtp = {
      provider: 'smtp' as const,
      from: 'new@example.test',
      host: 'smtp.example.test',
      port: 587,
      secure: false,
    };
    await expect(service.save(smtp)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await service.save({
      ...smtp,
      username: 'new-user',
      password: 'new-password',
    });
    expect(await service.read()).toMatchObject({
      provider: 'smtp',
      source: 'saved',
      usernameConfigured: true,
      passwordConfigured: true,
    });
    expect(JSON.stringify(await service.read())).not.toContain('new-password');
    expect(await service.resolve()).toMatchObject({
      username: 'new-user',
      password: 'new-password',
    });
    await expect(service.save({ from: smtp.from })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('reports absent credentials and encryption key explicitly', async () => {
    const empty = new ConfigService({
      messaging: { ...environment, resendApiKey: '', encryptionKey: '' },
    }) as ConfigService<AppConfig, true>;
    const other = new AuthEmailSettingsService(
      prisma as unknown as PrismaService,
      empty,
    );
    expect(await other.read()).toMatchObject({
      source: 'none',
      from: null,
      apiKeyConfigured: false,
    });
    await expect(other.resolve()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(other.save(dto)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('saves Amazon SES encrypted, keeps the keys on later saves, and refuses mixed fields', async () => {
    const ses = {
      from: 'admin@example.test',
      provider: 'ses' as const,
      region: 'eu-west-2',
      accessKeyId: 'AKIAEXAMPLEEXAMPLE12',
      secretAccessKey: 'secret/key+value',
    };
    expect(await service.save(ses)).toMatchObject({
      source: 'saved',
      provider: 'ses',
      region: 'eu-west-2',
      accessKeyIdConfigured: true,
      secretAccessKeyConfigured: true,
      apiKeyConfigured: false,
    });
    expect(JSON.stringify(saved)).not.toContain(ses.secretAccessKey);
    expect(JSON.stringify(saved)).not.toContain(ses.accessKeyId);
    await service.save({
      from: ses.from,
      provider: 'ses',
      region: 'eu-west-1',
    });
    expect(await service.resolve()).toEqual({
      provider: 'ses',
      from: ses.from,
      region: 'eu-west-1',
      accessKeyId: ses.accessKeyId,
      secretAccessKey: ses.secretAccessKey,
    });
    await expect(
      service.save({ ...ses, host: 'smtp.example.test' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.save({
        from: ses.from,
        provider: 'smtp',
        host: 'h',
        port: 587,
        secure: false,
        username: 'u',
        password: 'p',
        region: 'eu-west-2',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('needs SES keys when switching to SES', async () => {
    await service.save(dto);
    await expect(
      service.save({ from: dto.from, provider: 'ses', region: 'eu-west-2' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
