import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configuration, type AppConfig } from '../config/configuration';
import type { PrismaService } from '../database/prisma.service';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import { MessagingService } from './messaging.service';

const smtp = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
  verify: vi.fn(),
}));
vi.mock('nodemailer', () => ({ createTransport: smtp.createTransport }));

describe('SMTP environment file configuration', () => {
  let directory: string | undefined;

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    if (directory) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  });

  async function load(extra = '', overrides: Record<string, string> = {}) {
    for (const name of [
      'APP_ENV',
      'MESSAGE_PROVIDER',
      'MESSAGE_FROM',
      'DATABASE_URL',
      'PORT',
      'REDIS_URL',
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'AUTH_CODE_SECRET',
      'GOOGLE_CLIENT_ID',
      'SMTP_SETTINGS_ENCRYPTION_KEY',
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_SECURE',
      'SMTP_USERNAME',
      'SMTP_PASSWORD',
      'MAILTRAP_HOST',
      'MAILTRAP_PORT',
      'MAILTRAP_SECURE',
      'MAILTRAP_USERNAME',
      'MAILTRAP_PASSWORD',
    ])
      vi.stubEnv(name, undefined);
    for (const [name, value] of Object.entries(overrides))
      vi.stubEnv(name, value);

    directory = await mkdtemp(join(tmpdir(), 'ool-smtp-test-'));
    const envFilePath = join(directory, '.env');
    await writeFile(
      envFilePath,
      [
        'APP_ENV=local',
        'MESSAGE_PROVIDER=mailtrap',
        'MESSAGE_FROM=sender@example.test',
        'DATABASE_URL=postgresql://localhost/isolated',
        'JWT_ACCESS_SECRET=access',
        'JWT_REFRESH_SECRET=refresh',
        'AUTH_CODE_SECRET=code',
        'MAILTRAP_HOST=sandbox.smtp.mailtrap.io',
        'MAILTRAP_PORT=2525',
        'MAILTRAP_SECURE=false',
        'MAILTRAP_USERNAME=mailtrap-user',
        'MAILTRAP_PASSWORD=mailtrap-password',
        extra,
      ].join('\n'),
    );

    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          envFilePath,
          load: [configuration],
        }),
      ],
    }).compile();
    const config = module.get<ConfigService<AppConfig, true>>(ConfigService);
    const prisma = {
      authEmailSettings: { findUnique: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    smtp.verify.mockResolvedValue(true);
    smtp.sendMail.mockResolvedValue({
      accepted: ['recipient@example.test'],
      rejected: [],
    });
    smtp.createTransport.mockReturnValue({
      verify: smtp.verify,
      sendMail: smtp.sendMail,
    });
    const settings = new AuthEmailSettingsService(prisma, config);
    return {
      module,
      settings,
      messaging: new MessagingService(config, settings),
    };
  }

  const message = {
    to: 'recipient@example.test',
    subject: 'Test',
    text: 'Synthetic message',
  };

  it('loads Mailtrap from a dotenv file for auth fallback and other mail', async () => {
    const { module, settings, messaging } = await load();
    expect(await settings.read()).toMatchObject({
      source: 'environment',
      host: 'sandbox.smtp.mailtrap.io',
      username: 'mailtrap-user',
    });
    await messaging.sendAuth(message);
    await messaging.send(message);
    expect(smtp.createTransport).toHaveBeenCalledTimes(2);
    expect(smtp.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'sandbox.smtp.mailtrap.io',
        port: 2525,
        secure: false,
        requireTLS: true,
        auth: { user: 'mailtrap-user', pass: 'mailtrap-password' },
      }),
    );
    expect(smtp.verify).toHaveBeenCalledTimes(1);
    expect(smtp.sendMail).toHaveBeenCalledTimes(2);
    await module.close();
  });

  it('prefers process variables and generic SMTP for auth while retaining Mailtrap for other mail', async () => {
    const { module, messaging } = await load(
      [
        'SMTP_HOST=smtp.file.test',
        'SMTP_PORT=465',
        'SMTP_SECURE=true',
        'SMTP_USERNAME=generic-user',
        'SMTP_PASSWORD=generic-password',
      ].join('\n'),
      { SMTP_HOST: 'smtp.process.test' },
    );
    await messaging.sendAuth(message);
    await messaging.send(message);
    expect(smtp.createTransport).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        host: 'smtp.process.test',
        port: 465,
        secure: true,
        auth: { user: 'generic-user', pass: 'generic-password' },
      }),
    );
    expect(smtp.createTransport).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        host: 'sandbox.smtp.mailtrap.io',
      }),
    );
    await module.close();
  });

  it('rejects a partial SMTP override loaded from the dotenv file', async () => {
    await expect(load('SMTP_HOST=smtp.file.test')).rejects.toThrow(
      'SMTP_PORT is required',
    );
  });
});
