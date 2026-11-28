import { env } from './env';

export function configuration() {
  const provider = env.require('MESSAGE_PROVIDER');
  if (provider !== 'sendgrid' && provider !== 'resend') {
    throw new Error('MESSAGE_PROVIDER must be sendgrid or resend');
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
    messaging: {
      provider,
      from: env.require('MESSAGE_FROM'),
      apiKey: env.require(
        provider === 'sendgrid' ? 'SENDGRID_API_KEY' : 'RESEND_API_KEY',
      ),
    },
  };
}

export type AppConfig = ReturnType<typeof configuration>;
