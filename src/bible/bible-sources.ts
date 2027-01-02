import { NotFoundException } from '@nestjs/common';
import { BIBLE_BOOKS } from './bible-references';
import {
  esvToPassageHtml,
  parsePassageHtml,
  type PassageBlock,
} from './passage-format';
import { BibleClient, YouVersionClient } from './youversion.client';

const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export type Canon = 'old_testament' | 'new_testament' | 'deuterocanon';
export type VersionSummary = {
  id: string;
  abbreviation: string;
  title: string;
};
export type BibleVersion = VersionSummary & { copyright: string };
export type BibleBook = {
  id: string;
  title: string;
  canon: Canon;
  chapters: { number: string; passageId: string; verseCount: number }[];
};
export type SourcePassage = {
  passageId: string;
  reference: string;
  blocks: PassageBlock[];
};
export type Cached = <T>(
  key: string,
  ttl: number,
  load: () => Promise<T>,
) => Promise<T>;

/**
 * Somewhere Bibles come from. Each source's version ids are its own: digits for YouVersion,
 * `esv` for the ESV API, `ab-…` for API.Bible.
 */
export interface BibleSource {
  readonly name: string;
  readonly configured: boolean;
  owns(versionId: string): boolean;
  versions(): Promise<VersionSummary[]>;
  version(versionId: string): Promise<BibleVersion>;
  passage(versionId: string, passageId: string): Promise<SourcePassage>;
  books(versionId: string): Promise<BibleBook[]>;
}

const canonOf = (code: string): Canon =>
  BIBLE_BOOKS.find((book) => book.code === code)?.canon ?? 'deuterocanon';

type YvBible = {
  id: number;
  abbreviation?: string;
  title?: string;
  localized_title?: string;
  copyright?: string | null;
  promotional_content?: string | null;
};
type YvIndex = {
  books: {
    id: string;
    title: string;
    canon: Canon;
    chapters?: { id: string; passage_id: string; verses?: unknown[] }[];
  }[];
};

/** YouVersion Platform: every English Bible the church's app key is licensed for. */
export class YouVersionSource implements BibleSource {
  readonly name = 'YouVersion';
  readonly client: YouVersionClient;

  constructor(
    appKey: string | undefined,
    private readonly cached: Cached,
    fetcher?: typeof fetch,
  ) {
    this.client = new YouVersionClient(appKey, fetcher);
  }

  get configured() {
    return this.client.configured;
  }

  owns(versionId: string) {
    return /^\d+$/.test(versionId);
  }

  versions() {
    return this.cached('bible:yv:versions', DAY, async () => {
      const { data } = await this.client.get<{ data: YvBible[] }>('/bibles', {
        'language_ranges[]': 'en',
        page_size: '99',
      });
      return data.map((bible) => ({
        id: String(bible.id),
        abbreviation: bible.abbreviation ?? '',
        title: bible.localized_title ?? bible.title ?? '',
      }));
    });
  }

  version(versionId: string) {
    return this.cached(`bible:yv:${versionId}:version`, DAY, async () => {
      const bible = await this.client.get<YvBible>(`/bibles/${versionId}`);
      return {
        id: String(bible.id),
        abbreviation: bible.abbreviation ?? '',
        title: bible.localized_title ?? bible.title ?? '',
        copyright:
          bible.copyright?.trim() || bible.promotional_content?.trim() || '',
      };
    });
  }

  async passage(versionId: string, passageId: string) {
    const passage = await this.cached(
      `bible:${versionId}:passage-html:${passageId}`,
      DAY,
      () =>
        this.client.get<{ id: string; content: string; reference: string }>(
          `/bibles/${versionId}/passages/${encodeURIComponent(passageId)}`,
          { format: 'html' },
        ),
    );
    return {
      passageId: passage.id,
      reference: passage.reference,
      blocks: parsePassageHtml(passage.content),
    };
  }

  books(versionId: string) {
    return this.cached(`bible:${versionId}:books`, DAY, async () => {
      const index = await this.client.get<YvIndex>(
        `/bibles/${versionId}/index`,
      );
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

  /** The passage id YouVersion picks for a day of the year (1-366). */
  verseOfTheDay(dayOfYear: number) {
    return this.client.get<{ passage_id: string }>(
      `/verse-of-the-days/${dayOfYear}`,
    );
  }
}

export const ESV_BASE_URL = 'https://api.esv.org/v3';
/** The notice Crossway asks for wherever ESV text is shown. */
export const ESV_COPYRIGHT =
  'Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved.';

/** A passage id (JHN.3.16-18) as the ESV API's query: John 3:16-18. */
function esvQuery(passageId: string) {
  const [code, chapter, verses] = passageId.split('.');
  const book = BIBLE_BOOKS.find((item) => item.code === code);
  if (!book || chapter === 'INTRO')
    throw new NotFoundException('Passage not found');
  return `${book.name} ${chapter}${verses ? `:${verses}` : ''}`;
}

/**
 * Crossway's ESV API. Its terms cap how much text an app may keep, so passages are fetched each
 * time and never cached.
 */
export class EsvSource implements BibleSource {
  readonly name = 'ESV';
  private readonly client: BibleClient;

  constructor(apiKey: string | undefined, fetcher?: typeof fetch) {
    this.client = new BibleClient(
      'ESV',
      ESV_BASE_URL,
      apiKey,
      (key) => ({ authorization: `Token ${key}` }),
      fetcher,
    );
  }

  get configured() {
    return this.client.configured;
  }

  owns(versionId: string) {
    return versionId === 'esv';
  }

  versions() {
    return Promise.resolve([
      { id: 'esv', abbreviation: 'ESV', title: 'English Standard Version' },
    ]);
  }

  async version() {
    const [summary] = await this.versions();
    return { ...summary, copyright: ESV_COPYRIGHT };
  }

  async passage(_versionId: string, passageId: string) {
    const result = await this.client.get<{
      canonical?: string;
      passages?: string[];
    }>('/passage/html/', {
      q: esvQuery(passageId),
      'include-passage-references': 'false',
      'include-footnotes': 'false',
      'include-footnote-body': 'false',
      'include-audio-link': 'false',
      'include-short-copyright': 'false',
      'include-copyright': 'false',
      'include-css-link': 'false',
      'include-headings': 'true',
      'include-first-verse-numbers': 'true',
      'include-verse-numbers': 'true',
      'include-chapter-numbers': 'true',
      'wrapping-div': 'false',
    });
    const html = result.passages?.[0];
    if (!html) throw new NotFoundException('Passage not found');
    return {
      passageId,
      reference: result.canonical ?? esvQuery(passageId),
      blocks: parsePassageHtml(esvToPassageHtml(html)),
    };
  }

  books() {
    return Promise.resolve(
      BIBLE_BOOKS.map((book) => ({
        id: book.code,
        title: book.name,
        canon: book.canon,
        chapters: Array.from({ length: book.chapters }, (_, index) => ({
          number: String(index + 1),
          passageId: `${book.code}.${index + 1}`,
          verseCount: 0,
        })),
      })),
    );
  }
}

export const API_BIBLE_BASE_URL = 'https://api.scripture.api.bible/v1';
/** API.Bible's King James Version, the one it's used for when nothing else is chosen. */
export const API_BIBLE_KJV = 'de4e12af7f28f599-02';

type AbBible = {
  id: string;
  abbreviation?: string;
  abbreviationLocal?: string;
  name?: string;
  nameLocal?: string;
  copyright?: string;
  info?: string;
};

/** API.Bible ranges name both ends: JHN.3.16-18 becomes JHN.3.16-JHN.3.18. */
export function apiBiblePassageId(passageId: string) {
  const match = /^([^.]+)\.(\d+)\.(\d+)-(\d+)$/.exec(passageId);
  return match
    ? `${match[1]}.${match[2]}.${match[3]}-${match[1]}.${match[2]}.${match[4]}`
    : passageId;
}

/**
 * API.Bible (American Bible Society): the Bibles listed in API_BIBLE_IDS, KJV by default.
 * Passages aren't cached, as with the ESV.
 */
export class ApiBibleSource implements BibleSource {
  readonly name = 'API.Bible';
  private readonly client: BibleClient;

  constructor(
    apiKey: string | undefined,
    private readonly bibleIds: string[],
    baseUrl: string,
    private readonly cached: Cached,
    fetcher?: typeof fetch,
  ) {
    this.client = new BibleClient(
      'API.Bible',
      baseUrl,
      apiKey,
      (key) => ({ 'api-key': key }),
      fetcher,
    );
  }

  get configured() {
    return this.client.configured && this.bibleIds.length > 0;
  }

  owns(versionId: string) {
    return versionId.startsWith('ab-');
  }

  private bibleId(versionId: string) {
    const id = versionId.slice(3);
    if (!this.bibleIds.includes(id))
      throw new NotFoundException('That Bible version is not available');
    return id;
  }

  private summary(bible: AbBible): VersionSummary {
    return {
      id: `ab-${bible.id}`,
      abbreviation: bible.abbreviationLocal || bible.abbreviation || '',
      title: bible.nameLocal || bible.name || '',
    };
  }

  versions() {
    return this.cached('bible:ab:versions', DAY, async () => {
      const { data } = await this.client.get<{ data: AbBible[] }>('/bibles', {
        ids: this.bibleIds.join(','),
      });
      return data.map((bible) => this.summary(bible));
    });
  }

  version(versionId: string) {
    const id = this.bibleId(versionId);
    return this.cached(`bible:ab:${id}:version`, DAY, async () => {
      const { data } = await this.client.get<{ data: AbBible }>(
        `/bibles/${id}`,
      );
      return {
        ...this.summary(data),
        copyright: (data.copyright || data.info || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      };
    });
  }

  async passage(versionId: string, passageId: string) {
    const id = this.bibleId(versionId);
    const { data } = await this.client.get<{
      data: { id: string; reference: string; content: string };
    }>(`/bibles/${id}/passages/${apiBiblePassageId(passageId)}`, {
      'content-type': 'html',
      'include-notes': 'false',
      'include-titles': 'true',
      'include-chapter-numbers': 'false',
      'include-verse-numbers': 'true',
      'include-verse-spans': 'false',
    });
    return {
      passageId,
      reference: data.reference,
      blocks: parsePassageHtml(data.content),
    };
  }

  books(versionId: string) {
    const id = this.bibleId(versionId);
    return this.cached(`bible:ab:${id}:books`, DAY, async () => {
      const { data } = await this.client.get<{
        data: {
          id: string;
          name: string;
          chapters?: { id: string; number: string }[];
        }[];
      }>(`/bibles/${id}/books`, { 'include-chapters': 'true' });
      return data.map((book) => ({
        id: book.id,
        title: book.name,
        canon: canonOf(book.id),
        chapters: (book.chapters ?? [])
          .filter((chapter) => /^\d+$/.test(chapter.number))
          .map((chapter) => ({
            number: chapter.number,
            passageId: chapter.id,
            verseCount: 0,
          })),
      }));
    });
  }
}
