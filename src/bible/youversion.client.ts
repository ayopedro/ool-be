import {
  BadGatewayException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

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
    let response: Response;
    try {
      response = await this.fetcher(url, {
        headers: { 'x-yvp-app-key': this.appKey, accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new BadGatewayException('The Bible service could not be reached');
    }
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
    throw new BadGatewayException('The Bible service returned an error');
  }
}
