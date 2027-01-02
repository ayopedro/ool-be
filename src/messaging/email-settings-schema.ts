import type { SchemaObject } from '@nestjs/swagger';
import { object } from '../common/swagger-models';

/**
 * The saved email settings as the API returns them, for the sign-in and newsletter senders alike:
 * which providers they can use, and any fields only one of them has. Secrets are never returned,
 * only whether they're set.
 */
export function emailSettingsSchema(
  providers: string[],
  extra: Record<string, SchemaObject> = {},
) {
  return object({
    source: {
      type: 'string',
      enum: ['saved', 'environment', 'none', 'reconfiguration_required'],
    },
    provider: { type: 'string', enum: providers },
    from: { type: 'string', nullable: true },
    apiKeyConfigured: { type: 'boolean' },
    host: { type: 'string', nullable: true },
    port: { type: 'integer', nullable: true },
    secure: { type: 'boolean', nullable: true },
    usernameConfigured: { type: 'boolean' },
    passwordConfigured: { type: 'boolean' },
    region: { type: 'string', nullable: true },
    accessKeyIdConfigured: { type: 'boolean' },
    secretAccessKeyConfigured: { type: 'boolean' },
    ...extra,
  });
}
