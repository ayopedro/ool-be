import { MessageProvider } from '../messaging/message-provider.enum';
import { env } from './env';

export function configuration() {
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
  let messaging:
    | {
        provider: MessageProvider.Mailtrap;
        from: string;
        apiKey: string;
        sandboxId: string;
      }
    | {
        provider: MessageProvider.SendGrid | MessageProvider.Resend;
        from: string;
        apiKey: string;
      };
  if (provider === MessageProvider.Mailtrap) {
    const sandboxId = env.require('MAILTRAP_SANDBOX_ID');
    if (!/^\d+$/.test(sandboxId)) {
      throw new Error('MAILTRAP_SANDBOX_ID must be numeric');
    }
    messaging = {
      provider,
      from,
      apiKey: env.require('MAILTRAP_API_TOKEN'),
      sandboxId,
    };
  } else if (
    provider === MessageProvider.SendGrid ||
    provider === MessageProvider.Resend
  ) {
    messaging = {
      provider,
      from,
      apiKey: env.require(
        provider === MessageProvider.SendGrid
          ? 'SENDGRID_API_KEY'
          : 'RESEND_API_KEY',
      ),
    };
  } else {
    throw new Error('Invalid MESSAGE_PROVIDER');
  }

  return {
    app: { port: Number(env.require('PORT', '3000')) },
    database: { url: env.require('DATABASE_URL') },
    redis: { url: env.require('REDIS_URL', 'redis://localhost:6379') },
    jwt: {
      accessSecret: env.require('JWT_ACCESS_SECRET'),
      refreshSecret: env.require('JWT_REFRESH_SECRET'),
    },
    auth: {
      codeSecret: env.require('AUTH_CODE_SECRET'),
      googleClientId: env.require('GOOGLE_CLIENT_ID'),
    },
    messaging,
  };
}

export type AppConfig = ReturnType<typeof configuration>;
