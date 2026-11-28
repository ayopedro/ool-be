import { env } from './env';
import { messagingConfiguration } from './validation/messaging';

export function configuration() {
  const messaging = messagingConfiguration();

  return {
    app: {
      port: Number(env.require('PORT', '3000')),
      environment: env.require('APP_ENV'),
    },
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
