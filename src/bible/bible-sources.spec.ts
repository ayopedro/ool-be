import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { CacheService } from '../cache/cache.service';
import type { AppConfig } from '../config/configuration';
import { apiBiblePassageId, ESV_COPYRIGHT } from './bible-sources';
import { BibleService } from './bible.service';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const noCache = {
  get: () => Promise.resolve(undefined),
  set: () => Promise.resolve(true),
} as unknown as CacheService;

/** An ESV passage as the API returns it, with the extras its options turn off left in. */
const ESV_HTML =
  '<h2 class="extra_text">John 3:16–17 <small class="audio extra_text">(<a class="mp3link" href="x">Listen</a>)</small></h2>' +
  '<h3 id="p43003016_06-1">For God So Loved the World</h3>' +
  '<p id="p43003016_06-1" class="virtual"><b class="verse-num" id="v43003016-1">16&nbsp;</b><span class="woc">“For God so loved the world,<sup class="footnote"><a class="fn" href="#f1">1</a></sup> that he gave his only Son.</span> ' +
  '<b class="verse-num" id="v43003017-1">17&nbsp;</b><span class="woc">For God did not send his Son.</span></p>' +
  '<p>(<a href="http://www.esv.org" class="copyright">ESV</a>)</p>' +
  '<div class="footnotes extra_text"><h3>Footnotes</h3><p>[1] Or this</p></div>';

function setup(
  bible: Partial<AppConfig['bible']>,
  routes: Record<string, () => Response>,
) {
  const calls: { url: URL; headers: Record<string, string> }[] = [];
  const fetcher = vi.fn((url: URL, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    const route = routes[`${url.host}${url.pathname}`];
    return Promise.resolve(route ? route() : json({}, 404));
  }) as unknown as typeof fetch;
  const config = new ConfigService({
    bible: { timeZone: 'UTC', ...bible },
  }) as ConfigService<AppConfig, true>;
  return { service: new BibleService(config, noCache, fetcher), calls };
}

const youVersion = {
  'api.youversion.com/v1/bibles': () =>
    json({
      data: [
        { id: 1, abbreviation: 'KJV', title: 'King James Version' },
        { id: 114, abbreviation: 'NKJV', title: 'New King James Version' },
      ],
    }),
};
const apiBible = {
  'api.scripture.api.bible/v1/bibles': () =>
    json({
      data: [
        {
          id: 'de4e12af7f28f599-02',
          abbreviation: 'engKJV',
          abbreviationLocal: 'KJV',
          name: 'King James (Authorised) Version',
        },
      ],
    }),
  'api.scripture.api.bible/v1/bibles/de4e12af7f28f599-02': () =>
    json({
      data: {
        id: 'de4e12af7f28f599-02',
        abbreviationLocal: 'KJV',
        name: 'King James (Authorised) Version',
        copyright: '<p>PUBLIC DOMAIN except in the United Kingdom</p>',
      },
    }),
  'api.scripture.api.bible/v1/bibles/de4e12af7f28f599-02/passages/JHN.3.16-JHN.3.17':
    () =>
      json({
        data: {
          id: 'JHN.3.16-JHN.3.17',
          reference: 'John 3:16-17',
          content:
            '<h3 class="s1">The new birth</h3><p class="p"><span data-number="16" class="v">16</span><span class="wj">For God so loved the world.</span> <span data-number="17" class="v">17</span>For God sent not his Son.</p>',
        },
      }),
};

describe('Bible sources', () => {
  it('lists every source, once per version, and keeps NKJV as the default', async () => {
    const { service } = setup(
      { appKey: 'yv', esvApiKey: 'esv', apiBibleKey: 'ab' },
      { ...youVersion, ...apiBible },
    );
    expect(await service.versions()).toEqual([
      { id: '1', abbreviation: 'KJV', title: 'King James Version' },
      { id: '114', abbreviation: 'NKJV', title: 'New King James Version' },
      { id: 'esv', abbreviation: 'ESV', title: 'English Standard Version' },
    ]);
    expect(await service.defaultVersionId()).toBe('114');
  });

  it('uses KJV from API.Bible when YouVersion has none, and a configured default by name', async () => {
    const { service } = setup(
      { esvApiKey: 'esv', apiBibleKey: 'ab', defaultVersion: 'esv' },
      apiBible,
    );
    expect((await service.versions()).map((version) => version.id)).toEqual([
      'esv',
      'ab-de4e12af7f28f599-02',
    ]);
    expect(await service.defaultVersionId()).toBe('esv');
  });

  it('keeps the other sources when one fails', async () => {
    const { service } = setup(
      { appKey: 'yv', esvApiKey: 'esv', apiBibleKey: 'ab' },
      youVersion,
    );
    expect((await service.versions()).map((version) => version.id)).toEqual([
      '1',
      '114',
      'esv',
    ]);
  });

  it('reads an ESV passage: verse numbers, words of Christ and headings, without the extras', async () => {
    const { service, calls } = setup(
      { esvApiKey: 'secret' },
      {
        'api.esv.org/v3/passage/html/': () =>
          json({ canonical: 'John 3:16–17', passages: [ESV_HTML] }),
      },
    );
    const passage = await service.passage('JHN.3.16-17', 'esv');
    expect(calls[0].headers.authorization).toBe('Token secret');
    expect(calls[0].url.searchParams.get('q')).toBe('John 3:16-17');
    expect(passage).toEqual({
      passageId: 'JHN.3.16-17',
      reference: 'John 3:16–17',
      text: '“For God so loved the world, that he gave his only Son. For God did not send his Son.',
      blocks: [
        { kind: 'heading', text: 'For God So Loved the World' },
        {
          kind: 'paragraph',
          style: 'p',
          segments: [
            {
              text: '“For God so loved the world, that he gave his only Son. ',
              verse: '16',
              wj: true,
            },
            { text: 'For God did not send his Son.', verse: '17', wj: true },
          ],
        },
      ],
      version: {
        id: 'esv',
        abbreviation: 'ESV',
        title: 'English Standard Version',
        copyright: ESV_COPYRIGHT,
      },
    });
  });

  it('reads an API.Bible passage, naming both ends of a range', async () => {
    const { service, calls } = setup({ apiBibleKey: 'ab-key' }, apiBible);
    const passage = await service.passage('JHN.3.16-17', 'KJV');
    expect(
      calls.find((call) => call.url.pathname.includes('passages'))?.headers[
        'api-key'
      ],
    ).toBe('ab-key');
    expect(passage.blocks).toEqual([
      { kind: 'heading', text: 'The new birth' },
      {
        kind: 'paragraph',
        style: 'p',
        segments: [
          { text: 'For God so loved the world. ', verse: '16', wj: true },
          { text: 'For God sent not his Son.', verse: '17' },
        ],
      },
    ]);
    expect(passage.version.copyright).toBe(
      'PUBLIC DOMAIN except in the United Kingdom',
    );
  });

  it('turns verse ranges into API.Bible ids', () => {
    expect(apiBiblePassageId('JHN.3.16-18')).toBe('JHN.3.16-JHN.3.18');
    expect(apiBiblePassageId('JHN.3.16')).toBe('JHN.3.16');
    expect(apiBiblePassageId('JHN.3')).toBe('JHN.3');
  });

  it('lists ESV books from the canon, chapter by chapter', async () => {
    const { service } = setup({ esvApiKey: 'esv' }, {});
    const books = await service.books('esv');
    expect(books).toHaveLength(66);
    expect(books[42]).toMatchObject({
      id: 'JHN',
      title: 'John',
      canon: 'new_testament',
    });
    expect(books[42].chapters[2]).toEqual({
      number: '3',
      passageId: 'JHN.3',
      verseCount: 0,
    });
  });
});
