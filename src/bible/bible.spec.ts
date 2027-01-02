import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { CacheService } from '../cache/cache.service';
import type { AppConfig } from '../config/configuration';
import { dayInTimeZone, PASSAGE_ID_PATTERN } from './bible-dates';
import { BibleService } from './bible.service';

function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    store,
    get: (key: string) => Promise.resolve(store.get(key)),
    set: (key: string, value: unknown) => {
      store.set(key, value);
      return Promise.resolve(true);
    },
  } as unknown as CacheService & { store: Map<string, unknown> };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function service(
  routes: Record<string, () => Response>,
  bible: { appKey?: string; bibleId?: number; timeZone?: string } = {},
) {
  const calls: URL[] = [];
  const fetcher = vi.fn((url: URL, init: RequestInit) => {
    calls.push(url);
    expect((init.headers as Record<string, string>)['x-yvp-app-key']).toBe(
      'key',
    );
    const route = routes[url.pathname.replace('/v1', '')];
    return Promise.resolve(route ? route() : json({}, 404));
  }) as unknown as typeof fetch;
  const config = new ConfigService({
    bible: { appKey: 'key', timeZone: 'UTC', ...bible },
  }) as ConfigService<AppConfig, true>;
  const cache = memoryCache();
  return { service: new BibleService(config, cache, fetcher), calls, cache };
}

const routes = {
  '/bibles': () =>
    json({
      data: [{ id: 111, abbreviation: 'BSB', title: 'Berean Standard Bible' }],
    }),
  '/bibles/111': () =>
    json({
      id: 111,
      abbreviation: 'BSB',
      title: 'Berean Standard Bible',
      copyright: '  The Holy Bible, Berean Standard Bible  ',
    }),
  '/bibles/111/passages/JHN.3.16': () =>
    json({
      id: 'JHN.3.16',
      content:
        '<div><div class="p"><span class="yv-v" v="16"></span><span class="yv-vlbl">16</span>For God so loved the world... </div></div>',
      reference: 'John 3:16',
    }),
  '/verse-of-the-days/60': () => json({ day: 60, passage_id: 'JHN.3.16' }),
};

describe('Bible dates and passage ids', () => {
  it('counts the day of the year in the configured timezone', () => {
    const lateUtc = new Date('2027-02-28T23:30:00Z');
    expect(dayInTimeZone(lateUtc, 'UTC')).toEqual({
      date: '2027-02-28',
      dayOfYear: 59,
    });
    expect(dayInTimeZone(lateUtc, 'Africa/Lagos')).toEqual({
      date: '2027-03-01',
      dayOfYear: 60,
    });
    expect(
      dayInTimeZone(new Date('2028-12-31T12:00:00Z'), 'UTC').dayOfYear,
    ).toBe(366);
  });

  it.each(['JHN.3.16', 'JHN.3.16-18', 'JHN.3', 'GEN.INTRO', '1CO.13.4'])(
    'accepts %s',
    (id) => expect(PASSAGE_ID_PATTERN.test(id)).toBe(true),
  );

  it.each(['john 3:16', 'JHN.0', 'JHN.14.31-15.2', 'JHN', '../bibles', ''])(
    'rejects %s',
    (id) => expect(PASSAGE_ID_PATTERN.test(id)).toBe(false),
  );
});

describe('BibleService', () => {
  it("returns today's verse with text and copyright, and caches it", async () => {
    const { service: bible, calls } = service(routes);
    const now = new Date('2027-03-01T08:00:00Z');
    const verse = await bible.verseOfTheDay(now);
    expect(verse).toEqual({
      date: '2027-03-01',
      passageId: 'JHN.3.16',
      reference: 'John 3:16',
      text: 'For God so loved the world...',
      blocks: [
        {
          kind: 'paragraph',
          style: 'p',
          segments: [{ text: 'For God so loved the world... ', verse: '16' }],
        },
      ],
      version: {
        id: '111',
        abbreviation: 'BSB',
        title: 'Berean Standard Bible',
        copyright: 'The Holy Bible, Berean Standard Bible',
      },
    });
    const first = calls.length;
    await bible.verseOfTheDay(now);
    expect(calls).toHaveLength(first);
    expect(
      calls
        .find((url) => url.pathname === '/v1/bibles')
        ?.searchParams.getAll('language_ranges[]'),
    ).toEqual(['en']);
  });

  it('uses the configured Bible', async () => {
    const { service: bible, calls } = service(
      {
        ...routes,
        '/bibles': () =>
          json({
            data: [
              {
                id: 114,
                abbreviation: 'NKJV',
                title: 'New King James Version',
              },
              { id: 111, abbreviation: 'BSB', title: 'Berean Standard Bible' },
            ],
          }),
      },
      { bibleId: 111 },
    );
    await bible.passage('JHN.3.16');
    expect(calls.map((url) => url.pathname)).toContain(
      '/v1/bibles/111/passages/JHN.3.16',
    );
    expect(
      calls
        .find((url) => url.pathname.includes('passages'))
        ?.searchParams.get('format'),
    ).toBe('html');
  });

  it('prefers NKJV when it is licensed and no Bible is configured', async () => {
    const { service: bible } = service({
      ...routes,
      '/bibles': () =>
        json({
          data: [
            { id: 111, abbreviation: 'BSB', title: 'Berean Standard Bible' },
            { id: 114, abbreviation: 'NKJV', title: 'New King James Version' },
          ],
        }),
    });
    expect(await bible.defaultVersionId()).toBe('114');
  });

  it('falls back to the first licensed version when no preferred one is', async () => {
    const { service: bible } = service(routes);
    expect(await bible.defaultVersionId()).toBe('111');
  });

  it('only reads versions the app is licensed for', async () => {
    const { service: bible, calls } = service(routes);
    await expect(bible.passage('JHN.3.16', '999')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(calls.some((url) => url.pathname.includes('passages'))).toBe(false);
  });

  it('rejects malformed passage ids before calling YouVersion', async () => {
    const { service: bible, calls } = service(routes);
    await expect(bible.passage('JHN.3.16/../x')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(calls).toHaveLength(0);
  });

  it('maps YouVersion errors', async () => {
    const plain = (status: number) => () =>
      new Response('Rate limit exceeded.', { status });
    for (const [status, error] of [
      [404, NotFoundException],
      [403, ServiceUnavailableException],
      [429, ServiceUnavailableException],
    ] as const) {
      const { service: bible } = service({
        ...routes,
        '/bibles/111/passages/JHN.3.16': plain(status),
      });
      await expect(bible.passage('JHN.3.16')).rejects.toBeInstanceOf(error);
    }
  });

  it('reports that the Bible is not set up when there is no app key', async () => {
    const { service: bible } = service(routes, { appKey: undefined });
    await expect(bible.verseOfTheDay()).rejects.toThrow(
      'The Bible is not set up yet',
    );
  });

  it('refuses to start with an invalid timezone', () => {
    expect(() => service(routes, { timeZone: 'Mars/Olympus' })).toThrow();
  });

  it('lists books with chapters', async () => {
    const { service: bible } = service({
      ...routes,
      '/bibles/111/index': () =>
        json({
          books: [
            {
              id: 'JHN',
              title: 'John',
              canon: 'new_testament',
              chapters: [
                { id: '1', passage_id: 'JHN.1', verses: [{}, {}, {}] },
              ],
            },
          ],
        }),
    });
    await expect(bible.books()).resolves.toEqual([
      {
        id: 'JHN',
        title: 'John',
        canon: 'new_testament',
        chapters: [{ number: '1', passageId: 'JHN.1', verseCount: 3 }],
      },
    ]);
  });

  it('retries a YouVersion server error before giving up', async () => {
    let failures = 1;
    const { service: bible, calls } = service({
      ...routes,
      '/bibles': () =>
        failures-- > 0
          ? new Response('Connection terminated to backend', { status: 500 })
          : routes['/bibles'](),
    });
    await expect(bible.versions()).resolves.toHaveLength(1);
    expect(calls.filter((url) => url.pathname === '/v1/bibles')).toHaveLength(
      2,
    );
  });

  it('asks for at most 99 versions, the most YouVersion allows', async () => {
    const { service: bible, calls } = service(routes);
    await bible.versions();
    const request = calls.find((url) => url.pathname === '/v1/bibles');
    expect(Number(request?.searchParams.get('page_size'))).toBeLessThanOrEqual(
      99,
    );
  });
});
