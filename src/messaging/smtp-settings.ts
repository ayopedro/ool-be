import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SmtpSettingsDto } from './smtp-settings.dto';
import { SettingsEncryption } from './settings-encryption';

type StoredSmtp = {
  host: string | null;
  port: number | null;
  secure: boolean | null;
  encryptedUsername: string | null;
  encryptedPassword: string | null;
};

/** Columns written when email settings are saved, for any provider. */
export type EmailSettingsData = {
  provider: string;
  from: string;
  encryptedApiKey?: string;
  host?: string;
  port?: number;
  secure?: boolean;
  encryptedUsername?: string;
  encryptedPassword?: string;
  sesRegion?: string;
  encryptedAccessKeyId?: string;
  encryptedSecretAccessKey?: string;
};

/** Whether every SMTP column needed to send is saved. */
export function smtpComplete(saved: StoredSmtp) {
  return !!(
    saved.host &&
    saved.port !== null &&
    saved.secure !== null &&
    saved.encryptedUsername &&
    saved.encryptedPassword
  );
}

/** API-key providers take no SMTP fields; reject any that were sent. */
export function rejectSmtpFields(dto: SmtpSettingsDto, message: string) {
  if (
    dto.host !== undefined ||
    dto.port !== undefined ||
    dto.secure !== undefined ||
    dto.username !== undefined ||
    dto.password !== undefined
  )
    throw new BadRequestException(message);
}

export function saveSmtp(
  dto: SmtpSettingsDto,
  existing: StoredSmtp | null,
  encryption: SettingsEncryption,
) {
  if (!dto.host || dto.port === undefined || dto.secure === undefined)
    throw new BadRequestException('SMTP host, port and secure are required');
  if (
    (!dto.username && !existing?.encryptedUsername) ||
    (!dto.password && !existing?.encryptedPassword)
  )
    throw new BadRequestException(
      'SMTP username and password are required on first save or provider change',
    );
  const preserve = (
    value: string | undefined,
    encrypted: string | null | undefined,
  ) => {
    if (value) return encryption.encrypt(value);
    if (!encrypted)
      throw new BadRequestException(
        'SMTP username and password are required on first save or provider change',
      );
    encryption.decrypt(encrypted);
    return encrypted;
  };
  const encryptedUsername = preserve(dto.username, existing?.encryptedUsername);
  const encryptedPassword = preserve(dto.password, existing?.encryptedPassword);
  return {
    host: dto.host,
    port: dto.port,
    secure: dto.secure,
    encryptedUsername,
    encryptedPassword,
  };
}

export function resolveSmtp(saved: StoredSmtp, encryption: SettingsEncryption) {
  if (!smtpComplete(saved))
    throw new ServiceUnavailableException(
      'Saved SMTP settings require reconfiguration',
    );
  return {
    host: saved.host!,
    port: saved.port!,
    secure: saved.secure!,
    username: encryption.decrypt(saved.encryptedUsername!),
    password: encryption.decrypt(saved.encryptedPassword!),
  };
}

export function smtpView(saved: StoredSmtp | null) {
  return {
    host: saved?.host ?? null,
    port: saved?.port ?? null,
    secure: saved?.secure ?? null,
    usernameConfigured: !!saved?.encryptedUsername,
    passwordConfigured: !!saved?.encryptedPassword,
  };
}
