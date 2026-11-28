import { MessageProvider } from '../../messaging/message-provider.enum';
import { env } from '../env';

export function messagingConfiguration() {
  const appEnv = env.require('APP_ENV');
  if (!['local', 'staging', 'production'].includes(appEnv)) {
    throw new Error('APP_ENV must be local, staging, or production');
  }
  const provider = env.require('MESSAGE_PROVIDER');
  if (
    provider !== MessageProvider.SendGrid &&
    provider !== MessageProvider.Resend
  ) {
    throw new Error('MESSAGE_PROVIDER must be sendgrid or resend');
  }
  const encryptionKey = env('SMTP_SETTINGS_ENCRYPTION_KEY', '');
  if (
    encryptionKey &&
    (!/^[A-Za-z0-9+/]{43}=$/.test(encryptionKey) ||
      Buffer.from(encryptionKey, 'base64').length !== 32)
  ) {
    throw new Error(
      'SMTP_SETTINGS_ENCRYPTION_KEY must be a base64-encoded 32-byte key',
    );
  }
  const resendApiKey = env('RESEND_API_KEY', '');
  return {
    provider,
    from: env.require('MESSAGE_FROM'),
    apiKey:
      provider === MessageProvider.SendGrid
        ? env('SENDGRID_API_KEY', '')
        : resendApiKey,
    resendApiKey,
    encryptionKey,
  };
}
