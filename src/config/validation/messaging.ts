import { MessageProvider } from '../../messaging/message-provider.enum';
import { env } from '../env';

type MessagingConfiguration =
  | {
      provider: MessageProvider.Mailtrap;
      from: string;
      mailtrapSmtp: SmtpConfiguration | null;
      smtp: SmtpConfiguration | null;
      encryptionKey: string;
    }
  | {
      provider: MessageProvider.SendGrid | MessageProvider.Resend;
      from: string;
      apiKey: string;
      smtp: SmtpConfiguration | null;
      encryptionKey: string;
    };

export interface SmtpConfiguration {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
}

export function messagingConfiguration(): MessagingConfiguration {
  const appEnv = env.require('APP_ENV');
  if (!['local', 'staging', 'production'].includes(appEnv)) {
    throw new Error('APP_ENV must be local, staging, or production');
  }

  const provider = env.require('MESSAGE_PROVIDER');
  if (appEnv === 'production') {
    if (
      provider !== MessageProvider.SendGrid &&
      provider !== MessageProvider.Resend
    ) {
      throw new Error('Production MESSAGE_PROVIDER must be sendgrid or resend');
    }
  } else if (provider !== MessageProvider.Mailtrap) {
    throw new Error('Local and staging MESSAGE_PROVIDER must be mailtrap');
  }

  const from = env.require('MESSAGE_FROM');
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
  const smtpNames = [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_USERNAME',
    'SMTP_PASSWORD',
  ];
  const mailtrapNames = [
    'MAILTRAP_HOST',
    'MAILTRAP_PORT',
    'MAILTRAP_SECURE',
    'MAILTRAP_USERNAME',
    'MAILTRAP_PASSWORD',
  ];
  const mailtrapSmtp =
    provider === MessageProvider.Mailtrap &&
    mailtrapNames.some((name) => env(name))
      ? smtpConfiguration('MAILTRAP')
      : null;
  const smtp = smtpNames.some((name) => env(name))
    ? smtpConfiguration('SMTP')
    : mailtrapSmtp;
  if (provider === MessageProvider.Mailtrap) {
    return {
      provider,
      from,
      mailtrapSmtp,
      smtp,
      encryptionKey,
    };
  }

  if (
    provider === MessageProvider.SendGrid ||
    provider === MessageProvider.Resend
  ) {
    return {
      provider,
      from,
      apiKey: env(
        provider === MessageProvider.SendGrid
          ? 'SENDGRID_API_KEY'
          : 'RESEND_API_KEY',
        '',
      ),
      smtp,
      encryptionKey,
    };
  }

  throw new Error('Invalid MESSAGE_PROVIDER');
}

function smtpConfiguration(prefix: 'SMTP' | 'MAILTRAP'): SmtpConfiguration {
  const hostName = `${prefix}_HOST`;
  const portName = `${prefix}_PORT`;
  const secureName = `${prefix}_SECURE`;
  const host = env.require(hostName);
  if (
    !/^[a-zA-Z0-9.-]+$/.test(host) ||
    host.startsWith('.') ||
    host.endsWith('.')
  ) {
    throw new Error(`${hostName} must be a hostname or IPv4 address`);
  }
  const portValue = env.require(portName);
  const port = Number(portValue);
  if (
    !/^\d+$/.test(portValue) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(`${portName} must be an integer between 1 and 65535`);
  }
  const secureValue = env.require(secureName);
  if (secureValue !== 'true' && secureValue !== 'false') {
    throw new Error(`${secureName} must be true or false`);
  }
  return {
    host,
    port,
    secure: secureValue === 'true',
    user: env.require(`${prefix}_USERNAME`),
    password: env.require(`${prefix}_PASSWORD`),
  };
}
