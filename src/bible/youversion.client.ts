import {
  BadGatewayException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { errorMessage } from '../common/errors';

export const YOUVERSION_BASE_URL = 'https://api.youversion.com/v1';

type Query = Record<string, string | string[] | undefined>;

/** Thin REST client. Keeps the app key server-side and maps YouVersion errors to API errors. */
export class YouVersionClient {
  private readonly logger = new Logger(YouVersionClient.name);

  constructor(
    private readonly appKey: string | undefined,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  get configured() {
    return Boolean(this.appKey);
  }

  async get<T>(path: string, query: Query = {}): Promise<T> {
    if (!this.appKey)
      throw new ServiceUnavailableException('The Bible is not set up yet');
    const url = new URL(`${YOUVERSION_BASE_URL}${path}`);
    for (const [key, value] of Object.entries(query)) {
      for (const item of [value ?? []].flat())
        url.searchParams.append(key, item);
    }
    let response: Response | undefined;
    // YouVersion's edge sometimes answers 5xx ("Connection terminated to backend"); retry briefly.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt)
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
      try {
        response = await this.fetcher(url, {
          headers: {
            'x-yvp-app-key': this.appKey,
            accept: 'application/json',
          },
          signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        this.logger.warn(
          `YouVersion request failed for ${path}: ${errorMessage(error)}`,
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
        `YouVersion rejected the app key or Bible licence (HTTP ${response.status}) for ${path}`,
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
      .replaceAll(this.appKey, '***')
      .slice(0, 200);
    this.logger.error(
      `YouVersion returned HTTP ${response.status} for ${path}: ${detail}`,
    );
    throw new BadGatewayException('The Bible service returned an error');
  }
}
