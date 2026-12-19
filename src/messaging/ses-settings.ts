import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SesSettingsFields } from './ses-settings.dto';
import type { SettingsEncryption } from './settings-encryption';

type StoredSes = {
  sesRegion: string | null;
  encryptedAccessKeyId: string | null;
  encryptedSecretAccessKey: string | null;
};

const REQUIRED =
  'Amazon SES access key ID and secret access key are required on first save or provider change';

/** Whether every column needed to send through SES is saved. */
export function sesComplete(saved: StoredSes) {
  return !!(
    saved.sesRegion &&
    saved.encryptedAccessKeyId &&
    saved.encryptedSecretAccessKey
  );
}

/** Other providers take no SES fields; reject any that were sent. */
export function rejectSesFields(dto: SesSettingsFields, message: string) {
  if (
    dto.region !== undefined ||
    dto.accessKeyId !== undefined ||
    dto.secretAccessKey !== undefined
  )
    throw new BadRequestException(message);
}

/** Columns to save for SES. Keys left out keep the saved ones, when SES was already in use. */
export function saveSes(
  dto: SesSettingsFields,
  existing: StoredSes | null,
  encryption: SettingsEncryption,
) {
  if (!dto.region)
    throw new BadRequestException('Amazon SES region is required');
  const keep = (
    value: string | undefined,
    encrypted: string | null | undefined,
  ) => {
    if (value) return encryption.encrypt(value);
    if (!encrypted) throw new BadRequestException(REQUIRED);
    encryption.decrypt(encrypted);
    return encrypted;
  };
  return {
    sesRegion: dto.region,
    encryptedAccessKeyId: keep(dto.accessKeyId, existing?.encryptedAccessKeyId),
    encryptedSecretAccessKey: keep(
      dto.secretAccessKey,
      existing?.encryptedSecretAccessKey,
    ),
  };
}

export function resolveSes(saved: StoredSes, encryption: SettingsEncryption) {
  if (!sesComplete(saved))
    throw new ServiceUnavailableException(
      'Saved Amazon SES settings require reconfiguration',
    );
  return {
    region: saved.sesRegion!,
    accessKeyId: encryption.decrypt(saved.encryptedAccessKeyId!),
    secretAccessKey: encryption.decrypt(saved.encryptedSecretAccessKey!),
  };
}

export function sesView(saved: StoredSes | null) {
  return {
    region: saved?.sesRegion ?? null,
    accessKeyIdConfigured: !!saved?.encryptedAccessKeyId,
    secretAccessKeyConfigured: !!saved?.encryptedSecretAccessKey,
  };
}
