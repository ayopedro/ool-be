import { env } from './env';
import { messagingConfiguration } from './validation/messaging';
import { personalDataConfiguration } from './validation/personal-data';
import { corsConfiguration } from './validation/cors';

export function configuration() {
  const messaging = messagingConfiguration();

  return {
    app: {
      port: Number(env.require('PORT', '3000')),
      environment: env.require('APP_ENV'),
      // Proxies in front of the API (Railway has one), so rate limits see each visitor's own
      // address rather than the proxy's. 0 trusts none.
      trustProxyHops: trustProxyHops(env('TRUST_PROXY_HOPS', '1')),
    },
    database: { url: env.require('DATABASE_URL') },
    redis: { url: env.require('REDIS_URL', 'redis://localhost:6379') },
    jwt: {
      accessSecret: env.require('JWT_ACCESS_SECRET'),
      refreshSecret: env.require('JWT_REFRESH_SECRET'),
    },
    auth: {
      codeSecret: env.require('AUTH_CODE_SECRET'),
      googleClientId: env('GOOGLE_CLIENT_ID'),
    },
    push: { expoAccessToken: env('EXPO_ACCESS_TOKEN') || undefined },
    newsletter: {
      frontendUrl: env('FRONTEND_URL', ''),
      tokenSecret: env('NEWSLETTER_TOKEN_SECRET', ''),
      sanityProjectId: env('SANITY_PROJECT_ID', ''),
      sanityDataset: env('SANITY_DATASET', ''),
      sanityReadToken: env('SANITY_READ_TOKEN', ''),
    },
    bible: {
      appKey: env('YOUVERSION_APP_KEY') || undefined,
      bibleId: Number(env('YOUVERSION_BIBLE_ID', '')) || undefined,
      /** A version id or abbreviation, such as NKJV or esv. Defaults to NKJV where available. */
      defaultVersion: env('BIBLE_DEFAULT_VERSION') || undefined,
      esvApiKey: env('ESV_API_KEY') || undefined,
      apiBibleKey: env('API_BIBLE_KEY') || undefined,
      apiBibleIds:
        env('API_BIBLE_IDS')
          ?.split(',')
          .map((id) => id.trim())
          .filter(Boolean) || undefined,
      apiBibleUrl: env('API_BIBLE_URL') || undefined,
      timeZone: env('BIBLE_TIMEZONE') || 'UTC',
    },
    messaging,
    personalData: personalDataConfiguration(),
    cors: corsConfiguration(),
  };
}

export type AppConfig = ReturnType<typeof configuration>;

function trustProxyHops(value: string) {
  const hops = Number(value);
  if (!Number.isInteger(hops) || hops < 0 || hops > 5)
    throw new Error('TRUST_PROXY_HOPS must be a whole number from 0 to 5');
  return hops;
}
