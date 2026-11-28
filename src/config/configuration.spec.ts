import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configuration } from './configuration';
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
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost:5432/ool');
    vi.stubEnv('REDIS_URL', undefined);
    for (const name of [
      'NEWSLETTER_FRONTEND_URL',
      'NEWSLETTER_TOKEN_SECRET',
      'SANITY_PROJECT_ID',
      'SANITY_DATASET',
      'SANITY_READ_TOKEN',
    ]) vi.stubEnv(name, undefined);

    expect(configuration()).toEqual({
      app: { port: 3000, environment: 'production' },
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
      messaging: {
        provider: 'sendgrid',
        from: 'sender@example.test',
        apiKey: 'test-provider-key',
      },
    });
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

  it.each([undefined, '', 'development', 'Production'])(
    'rejects invalid APP_ENV %s',
    (value) => {
      vi.stubEnv('APP_ENV', value);
      expect(configuration).toThrow('APP_ENV');
    },
  );

  it.each(['local', 'staging'])(
    'requires Mailtrap credentials and sandbox in %s',
    (appEnv) => {
      vi.stubEnv('APP_ENV', appEnv);
      vi.stubEnv('DATABASE_URL', 'postgres://localhost/ool');
      vi.stubEnv('MESSAGE_PROVIDER', 'mailtrap');
      vi.stubEnv('MAILTRAP_API_TOKEN', 'sandbox-token');
      vi.stubEnv('MAILTRAP_SANDBOX_ID', '12345');
      expect(configuration().messaging).toEqual({
        provider: 'mailtrap',
        from: 'sender@example.test',
        apiKey: 'sandbox-token',
        sandboxId: '12345',
      });
      vi.stubEnv('MAILTRAP_API_TOKEN', '');
      expect(configuration).toThrow('MAILTRAP_API_TOKEN');
      vi.stubEnv('MAILTRAP_API_TOKEN', 'sandbox-token');
      vi.stubEnv('MAILTRAP_SANDBOX_ID', undefined);
      expect(configuration).toThrow('MAILTRAP_SANDBOX_ID');
      vi.stubEnv('MAILTRAP_SANDBOX_ID', '../send');
      expect(configuration).toThrow('MAILTRAP_SANDBOX_ID must be numeric');
    },
  );

  it.each([
    ['local', 'sendgrid'],
    ['local', 'resend'],
    ['staging', 'sendgrid'],
    ['staging', 'resend'],
    ['production', 'mailtrap'],
    ['production', 'other'],
  ])('rejects %s with provider %s', (appEnv, provider) => {
    vi.stubEnv('APP_ENV', appEnv);
    vi.stubEnv('MESSAGE_PROVIDER', provider);
    expect(configuration).toThrow('MESSAGE_PROVIDER');
  });
});
