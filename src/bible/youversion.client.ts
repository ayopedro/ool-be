import {
  BadGatewayException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { errorMessage } from '../common/errors';

export const YOUVERSION_BASE_URL = 'https://api.youversion.com/v1';

type Query = Record<string, string | string[] | undefined>;

/**
 * Thin REST client for a Bible provider. Keeps the key server-side and maps the provider's errors
 * to API errors.
 */
export class BibleClient {
  private readonly logger: Logger;

  constructor(
    private readonly name: string,
    private readonly baseUrl: string,
    private readonly key: string | undefined,
    private readonly authHeaders: (key: string) => Record<string, string>,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.logger = new Logger(`${name}Client`);
  }

  get configured() {
    return Boolean(this.key);
  }

  async get<T>(path: string, query: Query = {}): Promise<T> {
    if (!this.key)
      throw new ServiceUnavailableException('The Bible is not set up yet');
    const url = new URL(`${this.baseUrl.replace(/\/$/, '')}${path}`);
    for (const [key, value] of Object.entries(query)) {
      for (const item of [value ?? []].flat())
        url.searchParams.append(key, item);
    }
    let response: Response | undefined;
    // Providers' edges sometimes answer 5xx ("Connection terminated to backend"); retry briefly.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt)
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
      try {
        response = await this.fetcher(url, {
          headers: {
            ...this.authHeaders(this.key),
            accept: 'application/json',
          },
          signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        this.logger.warn(
          `${this.name} request failed for ${path}: ${errorMessage(error)}`,
        );
        response = undefined;
        continue;
      }
      if (response.status < 500) break;
    }
    if (!response)
      throw new BadGatewayException('The Bible service could not be reached');
    if (response.ok) return (await response.json()) as T;
    // Never read a 429 body as JSON: it is plain text.
    if (response.status === 404)
      throw new NotFoundException('Passage not found');
    if (response.status === 401 || response.status === 403) {
      this.logger.error(
        `${this.name} rejected the key or Bible licence (HTTP ${response.status}) for ${path}`,
      );
      throw new ServiceUnavailableException(
        'The Bible is not available right now',
      );
    }
    if (response.status === 429)
      throw new ServiceUnavailableException(
        'The Bible is busy right now. Try again shortly.',
      );
    const detail = (await response.text().catch(() => ''))
      .replaceAll(this.key, '***')
      .slice(0, 200);
    this.logger.error(
      `${this.name} returned HTTP ${response.status} for ${path}: ${detail}`,
    );
    throw new BadGatewayException('The Bible service returned an error');
  }
}

/** YouVersion Platform: the church's main Bible source and the verse of the day. */
export class YouVersionClient extends BibleClient {
  constructor(appKey: string | undefined, fetcher?: typeof fetch) {
    super(
      'YouVersion',
      YOUVERSION_BASE_URL,
      appKey,
      (key) => ({ 'x-yvp-app-key': key }),
      fetcher,
    );
  }
}
