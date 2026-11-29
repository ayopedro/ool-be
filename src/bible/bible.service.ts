import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache/cache.service';
import type { AppConfig } from '../config/configuration';
import { dayInTimeZone, PASSAGE_ID_PATTERN } from './bible-dates';
import { YouVersionClient } from './youversion.client';

/** Lets tests replace the HTTP client. */
export const BIBLE_FETCH = 'BIBLE_FETCH';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type ApiBible = {
  id: number;
  abbreviation?: string;
  title?: string;
  localized_title?: string;
  copyright?: string | null;
  promotional_content?: string | null;
};
type ApiPassage = { id: string; content: string; reference: string };
type ApiIndex = {
  books: {
    id: string;
    title: string;
    canon: string;
    chapters?: { id: string; passage_id: string; verses?: unknown[] }[];
  }[];
};

export type BibleVersion = {
  id: number;
  abbreviation: string;
  title: string;
  copyright: string;
};

@Injectable()
export class BibleService {
  private readonly client: YouVersionClient;
  private readonly configuredBibleId?: number;
  private readonly timeZone: string;

  constructor(
    @Inject(ConfigService) config: ConfigService<AppConfig, true>,
    @Inject(CacheService) private readonly cache: CacheService,
    @Optional() @Inject(BIBLE_FETCH) fetcher?: typeof fetch,
  ) {
    const bible = config.get('bible', { infer: true });
    this.client = new YouVersionClient(bible.appKey, fetcher);
    this.configuredBibleId = bible.bibleId;
    this.timeZone = bible.timeZone;
    // Fail at startup, not on the first request.
    dayInTimeZone(new Date(), this.timeZone);
  }

  private async cached<T>(
    key: string,
    ttl: number,
    load: () => Promise<T>,
  ): Promise<T> {
    const hit = await this.cache.get<T>(key).catch(() => undefined);
    if (hit !== undefined) return hit;
    const value = await load();
    await this.cache.set(key, value, ttl).catch(() => false);
    return value;
  }

  /** The configured Bible, or the first English Bible the app key is licensed for. */
  private async bibleId(): Promise<number> {
    if (this.configuredBibleId) return this.configuredBibleId;
    return this.cached('bible:default-id', DAY, async () => {
      const { data } = await this.client.get<{ data: ApiBible[] }>('/bibles', {
        'language_ranges[]': 'en',
        page_size: '1',
      });
      if (!data[0])
        throw new ServiceUnavailableException('No Bible is licensed yet');
      return data[0].id;
    });
  }

  async version(): Promise<BibleVersion> {
    const id = await this.bibleId();
    return this.cached(`bible:${id}:version`, DAY, async () => {
      const bible = await this.client.get<ApiBible>(`/bibles/${id}`);
      const copyright =
        bible.copyright?.trim() || bible.promotional_content?.trim() || '';
      return {
        id: bible.id,
        abbreviation: bible.abbreviation ?? '',
        title: bible.localized_title ?? bible.title ?? '',
        copyright,
      };
    });
  }

  async passage(passageId: string) {
    if (!PASSAGE_ID_PATTERN.test(passageId))
      throw new BadRequestException(
        'Use a passage like JHN.3.16, JHN.3.16-18 or JHN.3',
      );
    const id = await this.bibleId();
    const [passage, version] = await Promise.all([
      this.cached(`bible:${id}:passage:${passageId}`, DAY, () =>
        this.client.get<ApiPassage>(
          `/bibles/${id}/passages/${encodeURIComponent(passageId)}`,
          { format: 'text' },
        ),
      ),
      this.version(),
    ]);
    return {
      passageId: passage.id,
      reference: passage.reference,
      text: passage.content.trim(),
      version,
    };
  }

  async verseOfTheDay(now = new Date()) {
    const { date, dayOfYear } = dayInTimeZone(now, this.timeZone);
    const { passage_id } = await this.cached(
      `bible:votd:${date}`,
      DAY + 2 * HOUR,
      () =>
        this.client.get<{ passage_id: string }>(
          `/verse-of-the-days/${dayOfYear}`,
        ),
    );
    return { date, ...(await this.passage(passage_id)) };
  }

  async books() {
    const id = await this.bibleId();
    return this.cached(`bible:${id}:books`, DAY, async () => {
      const index = await this.client.get<ApiIndex>(`/bibles/${id}/index`);
      return index.books.map((book) => ({
        id: book.id,
        title: book.title,
        canon: book.canon,
        chapters: (book.chapters ?? []).map((chapter) => ({
          number: chapter.id,
          passageId: chapter.passage_id,
          verseCount: chapter.verses?.length ?? 0,
        })),
      }));
    });
  }
}
