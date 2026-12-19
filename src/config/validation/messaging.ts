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
  // SNS topics Amazon SES sends bounce and complaint notifications to. Only these are trusted.
  const sesNotificationTopicArns = env('SES_NOTIFICATION_TOPIC_ARNS', '')
    .split(',')
    .map((arn) => arn.trim())
    .filter(Boolean);
  for (const arn of sesNotificationTopicArns)
    if (!/^arn:aws(-[a-z]+)?:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+$/.test(arn))
      throw new Error(
        'SES_NOTIFICATION_TOPIC_ARNS must be comma-separated SNS topic ARNs',
      );
  return {
    provider,
    from: env.require('MESSAGE_FROM'),
    apiKey:
      provider === MessageProvider.SendGrid
        ? env('SENDGRID_API_KEY', '')
        : resendApiKey,
    resendApiKey,
    encryptionKey,
    sesNotificationTopicArns,
  };
}
