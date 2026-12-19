import { env } from '../env';

/** An origin such as https://example.org: scheme, host and port, nothing else. */
function origin(value: string, name: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      `${name} must be a website origin such as https://example.org`,
    );
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin === 'null')
    throw new Error(
      `${name} must be a website origin such as https://example.org`,
    );
  return url.origin;
}

/**
 * Websites allowed to call the API from a browser: the website (FRONTEND_URL) and any listed
 * in CORS_ORIGINS. Locally, any localhost port too. The app and servers send no Origin and
 * aren't affected.
 */
export function corsConfiguration() {
  const frontend = env('FRONTEND_URL', '').trim();
  const origins = new Set(
    env('CORS_ORIGINS', '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => origin(value, 'CORS_ORIGINS')),
  );
  if (frontend) origins.add(origin(frontend, 'FRONTEND_URL'));
  return {
    origins: [...origins],
    allowLocalhost: env('APP_ENV', '') === 'local',
  };
}

const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Whether a browser on `requestOrigin` may read the API's responses. */
export function corsAllows(
  config: ReturnType<typeof corsConfiguration>,
  requestOrigin: string | undefined,
) {
  if (!requestOrigin) return true;
  if (config.origins.includes(requestOrigin)) return true;
  return config.allowLocalhost && LOCALHOST.test(requestOrigin);
}
