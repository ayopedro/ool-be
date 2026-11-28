import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration';
import { NewsletterContentService } from './newsletter-content.service';
import { renderNewsletter } from './newsletter-content';

const config = new ConfigService({
  newsletter: {
    sanityProjectId: 'abc123',
    sanityDataset: 'production',
    sanityReadToken: '',
  },
}) as ConfigService<AppConfig, true>;

const block = {
  _type: 'block',
  style: 'normal',
  children: [
    { _type: 'span', text: '<script> & "hello"', marks: ['strong', 'link1'] },
  ],
  markDefs: [
    { _key: 'link1', _type: 'link', href: 'https://example.test/?a=1&b=2' },
  ],
};

describe('newsletter Sanity content', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('escapes content and renders safe links and lists to HTML and text', () => {
    const result = renderNewsletter([
      block,
      {
        _type: 'block',
        listItem: 'bullet',
        level: 1,
        children: [{ _type: 'span', text: 'Item', marks: ['em'] }],
      },
    ]);
    expect(result.html).toContain('&lt;script&gt; &amp; &quot;hello&quot;');
    expect(result.html).toContain('href="https://example.test/?a=1&amp;b=2"');
    expect(result.html).toContain('<ul>\n<li><em>Item</em></li>\n</ul>');
    expect(result.text).toContain('(https://example.test/?a=1&b=2)');
    expect(result.html).not.toContain('<script>');
  });

  it('rejects unsafe links and unsupported content instead of silently dropping it', () => {
    expect(() =>
      renderNewsletter([
        {
          ...block,
          markDefs: [
            { _key: 'link1', _type: 'link', href: 'javascript:alert(1)' },
          ],
        },
      ]),
    ).toThrow();
    expect(() =>
      renderNewsletter([{ ...block, children: [{ _type: 'image' }] }]),
    ).toThrow();
    expect(() =>
      renderNewsletter([{ ...block, listItem: 'bullet', level: 2 }]),
    ).toThrow();
    expect(() =>
      renderNewsletter([
        {
          ...block,
          children: [{ _type: 'span', text: 'hi', marks: ['underline'] }],
        },
      ]),
    ).toThrow();
  });

  it('fetches a published document and checks its revision before rendering', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        result: {
          _id: 'news-1',
          _rev: 'rev-1',
          subject: 'Subject',
          body: [block],
        },
      }),
    });
    vi.stubGlobal('fetch', fetch);
    const service = new NewsletterContentService(config);
    const result = await service.load({
      documentId: 'news-1',
      revision: 'rev-1',
    });
    expect(result.subject).toBe('Subject');
    const url = fetch.mock.calls[0][0] as URL;
    expect(url.searchParams.get('perspective')).toBe('published');
    expect(url.searchParams.get('$id')).toBe('"news-1"');
    await expect(
      service.load({ documentId: 'news-1', revision: 'old' }),
    ).rejects.toMatchObject({ status: 409 });
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ result: null }),
    });
    await expect(
      service.load({ documentId: 'news-1', revision: 'rev-1' }),
    ).rejects.toMatchObject({ status: 404 });
    fetch.mockResolvedValueOnce({ ok: false });
    await expect(
      service.load({ documentId: 'news-1', revision: 'rev-1' }),
    ).rejects.toMatchObject({ status: 502 });
  });
});
