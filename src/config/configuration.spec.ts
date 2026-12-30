import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configuration } from './configuration';
import { corsAllows } from './validation/cors';
import { env } from './env';

afterEach(() => vi.unstubAllEnvs());

describe('env', () => {
  it('returns undefined for missing values and preserves configured strings', () => {
    vi.stubEnv('TEST_ENV', undefined);
    expect(env('TEST_ENV')).toBeUndefined();
    expect(env('TEST_ENV', 'default')).toBe('default');
    expect(env.require('TEST_ENV', 'default')).toBe('default');
    vi.stubEnv('TEST_ENV', '');
    expect(env('TEST_ENV')).toBe('');
    expect(env('TEST_ENV', 'default')).toBe('');
    expect(() => env.require('TEST_ENV', 'default')).toThrow(
      'TEST_ENV is required',
    );
    vi.stubEnv('TEST_ENV', 'value');
    expect(env.require('TEST_ENV')).toBe('value');
    expect(env.require('TEST_ENV', 'default')).toBe('value');
  });

  it.each([undefined, ''])('rejects missing required values', (value) => {
    vi.stubEnv('TEST_ENV', value);
    expect(() => env.require('TEST_ENV')).toThrow('TEST_ENV is required');
    expect(() => env.require('TEST_ENV', '')).toThrow('TEST_ENV is required');
  });
});

describe('configuration', () => {
  beforeEach(() => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
  });

  it('uses the default port and reads the database URL', () => {
    vi.stubEnv('PORT', undefined);
    vi.stubEnv('TRUST_PROXY_HOPS', undefined);
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost:5432/ool');
    vi.stubEnv('REDIS_URL', undefined);
    for (const name of [
      'FRONTEND_URL',
      'NEWSLETTER_TOKEN_SECRET',
      'SANITY_PROJECT_ID',
      'SANITY_DATASET',
      'SANITY_READ_TOKEN',
    ])
      vi.stubEnv(name, undefined);

    expect(configuration()).toEqual({
      app: { port: 3000, environment: 'production', trustProxyHops: 1 },
      database: { url: 'postgresql://localhost:5432/ool' },
      redis: { url: 'redis://localhost:6379' },
      jwt: {
        accessSecret: 'test-access-secret',
        refreshSecret: 'test-refresh-secret',
      },
      auth: {
        codeSecret: 'test-code-secret',
        googleClientId: 'test-google-client',
      },
      newsletter: {
        frontendUrl: '',
        tokenSecret: '',
        sanityProjectId: '',
        sanityDataset: '',
        sanityReadToken: '',
      },
      push: { expoAccessToken: undefined },
      bible: { appKey: undefined, bibleId: undefined, timeZone: 'UTC' },
      messaging: {
        provider: 'sendgrid',
        from: 'sender@example.test',
        apiKey: 'test-provider-key',
        encryptionKey: '',
        resendApiKey: 'test-resend-key',
        sesNotificationTopicArns: [],
      },
      personalData: {
        encryptionKey: process.env.PERSONAL_DATA_ENCRYPTION_KEY,
      },
      cors: { origins: [], allowLocalhost: false },
    });
  });

  it('needs a valid key for dates of birth', () => {
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/ool');
    vi.stubEnv('PERSONAL_DATA_ENCRYPTION_KEY', undefined);
    expect(configuration).toThrow('PERSONAL_DATA_ENCRYPTION_KEY is required');
    vi.stubEnv('PERSONAL_DATA_ENCRYPTION_KEY', 'short');
    expect(configuration).toThrow('PERSONAL_DATA_ENCRYPTION_KEY must be');
  });

  it('allows the website and listed origins to call the API', () => {
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/ool');
    vi.stubEnv('FRONTEND_URL', 'https://church.example/portal');
    vi.stubEnv('CORS_ORIGINS', ' https://www.church.example ,');
    const cors = configuration().cors;
    expect(cors).toEqual({
      origins: ['https://www.church.example', 'https://church.example'],
      allowLocalhost: false,
    });
    expect(corsAllows(cors, 'https://church.example')).toBe(true);
    expect(corsAllows(cors, undefined)).toBe(true);
    expect(corsAllows(cors, 'https://evil.example')).toBe(false);
    expect(corsAllows(cors, 'http://localhost:5173')).toBe(false);
    expect(
      corsAllows({ ...cors, allowLocalhost: true }, 'http://localhost:5173'),
    ).toBe(true);
    vi.stubEnv('CORS_ORIGINS', 'not a url');
    expect(configuration).toThrow('CORS_ORIGINS must be');
  });

  it('parses a configured port', () => {
    vi.stubEnv('PORT', '8080');
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/ool');
    vi.stubEnv('REDIS_URL', 'redis://localhost:6380/1');
    expect(configuration().app.port).toBe(8080);
    expect(configuration().redis.url).toBe('redis://localhost:6380/1');
  });

  it.each([undefined, ''])('rejects missing DATABASE_URL', (url) => {
    vi.stubEnv('PORT', undefined);
    vi.stubEnv('DATABASE_URL', url);
    expect(configuration).toThrow('DATABASE_URL');
  });

  it.each(['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'])(
    'rejects missing %s',
    (name) => {
      vi.stubEnv('DATABASE_URL', 'postgres://localhost/ool');
      vi.stubEnv(name, undefined);
      expect(configuration).toThrow(name);
    },
  );

  it('reads how many proxies to trust, from 0 up', () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost:5432/ool');
    vi.stubEnv('TRUST_PROXY_HOPS', '0');
    expect(configuration().app.trustProxyHops).toBe(0);
    for (const value of ['-1', '1.5', 'yes', '9']) {
      vi.stubEnv('TRUST_PROXY_HOPS', value);
      expect(configuration).toThrow('TRUST_PROXY_HOPS');
    }
  });

  it.each([undefined, '', 'development', 'Production'])(
    'rejects invalid APP_ENV %s',
    (value) => {
      vi.stubEnv('APP_ENV', value);
      expect(configuration).toThrow('APP_ENV');
    },
  );

  it.each(['local', 'staging', 'production'])(
    'allows Resend in %s',
    (appEnv) => {
      vi.stubEnv('DATABASE_URL', 'postgres://localhost/ool');
      vi.stubEnv('APP_ENV', appEnv);
      vi.stubEnv('MESSAGE_PROVIDER', 'resend');
      expect(configuration().messaging).toMatchObject({
        provider: 'resend',
        apiKey: 'test-resend-key',
      });
    },
  );

  it('rejects an invalid encryption key', () => {
    vi.stubEnv('SMTP_SETTINGS_ENCRYPTION_KEY', 'invalid');
    expect(configuration).toThrow('SMTP_SETTINGS_ENCRYPTION_KEY');
  });

  it.each([
    ['local', 'mailtrap'],
    ['staging', 'mailtrap'],
    ['production', 'mailtrap'],
    ['production', 'other'],
  ])('rejects %s with provider %s', (appEnv, provider) => {
    vi.stubEnv('APP_ENV', appEnv);
    vi.stubEnv('MESSAGE_PROVIDER', provider);
    expect(configuration).toThrow('MESSAGE_PROVIDER');
  });
});
