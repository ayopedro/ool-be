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
import { parsePassageHtml, passagePlainText } from './passage-format';

/** Preferred versions, in order, when YOUVERSION_BIBLE_ID is not set. The first one licensed wins. */
export const PREFERRED_VERSIONS = ['NKJV', 'KJV', 'NIVUK11', 'NIV11'];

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

  /** English Bibles the app key is licensed for. */
  async versions() {
    return this.cached('bible:versions', DAY, async () => {
      const { data } = await this.client.get<{ data: ApiBible[] }>('/bibles', {
        'language_ranges[]': 'en',
        page_size: '100',
      });
      return data.map((bible) => ({
        id: bible.id,
        abbreviation: bible.abbreviation ?? '',
        title: bible.localized_title ?? bible.title ?? '',
      }));
    });
  }

  /**
   * The Bible to use: a requested version (it must be licensed), else YOUVERSION_BIBLE_ID,
   * else the first preferred version that is licensed (NKJV first), else the first licensed one.
   */
  private async bibleId(requested?: number): Promise<number> {
    if (requested !== undefined) {
      const versions = await this.versions();
      if (!versions.some((version) => version.id === requested))
        throw new BadRequestException('That Bible version is not available');
      return requested;
    }
    if (this.configuredBibleId) return this.configuredBibleId;
    const versions = await this.versions();
    const preferred = PREFERRED_VERSIONS.map((abbreviation) =>
      versions.find(
        (version) => version.abbreviation.toUpperCase() === abbreviation,
      ),
    ).find(Boolean);
    const chosen = preferred ?? versions[0];
    if (!chosen)
      throw new ServiceUnavailableException('No Bible is licensed yet');
    return chosen.id;
  }

  async defaultVersionId() {
    return this.bibleId();
  }

  async version(requested?: number): Promise<BibleVersion> {
    return this.versionById(await this.bibleId(requested));
  }

  /** Version details for an id that has already been resolved and checked. */
  private versionById(id: number): Promise<BibleVersion> {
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

  /** A passage as plain text plus structured blocks with verse numbers, paragraphs and headings. */
  async passage(passageId: string, requestedVersion?: number) {
    if (!PASSAGE_ID_PATTERN.test(passageId))
      throw new BadRequestException(
        'Use a passage like JHN.3.16, JHN.3.16-18 or JHN.3',
      );
    const id = await this.bibleId(requestedVersion);
    const [passage, version] = await Promise.all([
      this.cached(`bible:${id}:passage-html:${passageId}`, DAY, () =>
        this.client.get<ApiPassage>(
          `/bibles/${id}/passages/${encodeURIComponent(passageId)}`,
          { format: 'html' },
        ),
      ),
      this.versionById(id),
    ]);
    const blocks = parsePassageHtml(passage.content);
    return {
      passageId: passage.id,
      reference: passage.reference,
      text: passagePlainText(blocks),
      blocks,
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

  async books(requestedVersion?: number) {
    const id = await this.bibleId(requestedVersion);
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
