import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache/cache.service';
import { errorMessage } from '../common/errors';
import type { AppConfig } from '../config/configuration';
import { dayInTimeZone, PASSAGE_ID_PATTERN } from './bible-dates';
import {
  API_BIBLE_BASE_URL,
  API_BIBLE_KJV,
  ApiBibleSource,
  type BibleSource,
  type BibleVersion,
  DAY,
  EsvSource,
  type VersionSummary,
  YouVersionSource,
} from './bible-sources';
import { passagePlainText } from './passage-format';

export type { BibleVersion } from './bible-sources';

/**
 * Versions in order of preference when none is configured. The first one available wins, so the
 * church reads the NKJV unless it isn't licensed.
 */
export const PREFERRED_VERSIONS = ['NKJV', 'KJV', 'NIVUK11', 'NIV11', 'ESV'];

/** Lets tests replace the HTTP client. */
export const BIBLE_FETCH = 'BIBLE_FETCH';

const HOUR = 3_600_000;

/**
 * The Bible, from YouVersion and, where keys are set, the ESV API and API.Bible. Members choose
 * from every version these offer; a version two sources share is listed once, from YouVersion.
 */
@Injectable()
export class BibleService {
  private readonly logger = new Logger(BibleService.name);
  private readonly youVersion: YouVersionSource;
  private readonly sources: BibleSource[];
  private readonly configuredVersion?: string;
  private readonly timeZone: string;

  constructor(
    config: ConfigService<AppConfig, true>,
    private readonly cache: CacheService,
    @Optional() @Inject(BIBLE_FETCH) fetcher?: typeof fetch,
  ) {
    const bible = config.get('bible', { infer: true });
    const cached = this.cached.bind(this);
    this.youVersion = new YouVersionSource(bible.appKey, cached, fetcher);
    this.sources = [
      this.youVersion,
      new EsvSource(bible.esvApiKey, fetcher),
      new ApiBibleSource(
        bible.apiBibleKey,
        bible.apiBibleIds ?? [API_BIBLE_KJV],
        bible.apiBibleUrl ?? API_BIBLE_BASE_URL,
        cached,
        fetcher,
      ),
    ];
    this.configuredVersion =
      bible.defaultVersion?.trim() ||
      (bible.bibleId ? String(bible.bibleId) : undefined);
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

  private source(versionId: string) {
    const source = this.sources.find(
      (item) => item.configured && item.owns(versionId),
    );
    if (!source)
      throw new BadRequestException('That Bible version is not available');
    return source;
  }

  /** Every English Bible available, YouVersion's first. One source failing leaves the others. */
  async versions(): Promise<VersionSummary[]> {
    const configured = this.sources.filter((source) => source.configured);
    if (!configured.length)
      throw new ServiceUnavailableException('The Bible is not set up yet');
    const lists = await Promise.all(
      configured.map((source) =>
        source.versions().catch((error: unknown) => {
          if (configured.length === 1) throw error;
          this.logger.warn(
            `${source.name} versions could not be loaded: ${errorMessage(error)}`,
          );
          return [];
        }),
      ),
    );
    const seen = new Set<string>();
    return lists.flat().filter((version) => {
      const key = version.abbreviation.toUpperCase();
      if (key && seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * The version to use: a requested one (it must be available), else BIBLE_DEFAULT_VERSION or
   * YOUVERSION_BIBLE_ID, else the first preferred version available (NKJV first), else the first.
   */
  private async versionId(requested?: string): Promise<string> {
    const versions = await this.versions();
    const find = (wanted: string) =>
      versions.find(
        (version) =>
          version.id === wanted ||
          version.abbreviation.toUpperCase() === wanted.toUpperCase(),
      );
    if (requested !== undefined) {
      const version = find(requested);
      if (!version)
        throw new BadRequestException('That Bible version is not available');
      return version.id;
    }
    const chosen =
      [this.configuredVersion, ...PREFERRED_VERSIONS]
        .filter((wanted): wanted is string => Boolean(wanted))
        .map(find)
        .find(Boolean) ?? versions[0];
    if (!chosen)
      throw new ServiceUnavailableException('No Bible is licensed yet');
    return chosen.id;
  }

  async defaultVersionId() {
    return this.versionId();
  }

  async version(requested?: string): Promise<BibleVersion> {
    const id = await this.versionId(requested);
    return this.source(id).version(id);
  }

  /** A passage as plain text plus structured blocks with verse numbers, paragraphs and headings. */
  async passage(passageId: string, requestedVersion?: string) {
    if (!PASSAGE_ID_PATTERN.test(passageId))
      throw new BadRequestException(
        'Use a passage like JHN.3.16, JHN.3.16-18 or JHN.3',
      );
    const id = await this.versionId(requestedVersion);
    const source = this.source(id);
    const [passage, version] = await Promise.all([
      source.passage(id, passageId),
      source.version(id),
    ]);
    return {
      passageId: passage.passageId,
      reference: passage.reference,
      text: passagePlainText(passage.blocks),
      blocks: passage.blocks,
      version,
    };
  }

  /** YouVersion picks the verse; it's shown in the church's version. */
  async verseOfTheDay(now = new Date()) {
    const { date, dayOfYear } = dayInTimeZone(now, this.timeZone);
    const { passage_id } = await this.cached(
      `bible:votd:${date}`,
      DAY + 2 * HOUR,
      () => this.youVersion.verseOfTheDay(dayOfYear),
    );
    return { date, ...(await this.passage(passage_id)) };
  }

  async books(requestedVersion?: string) {
    const id = await this.versionId(requestedVersion);
    return this.source(id).books(id);
  }
}
