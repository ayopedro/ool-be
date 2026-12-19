import { describe, expect, it } from 'vitest';
import {
  EMAIL_LOGO_CID,
  EMAIL_OASIS_LOGO_CID,
  inlineImagesFor,
  authenticationEmailHtml,
  newsletterCampaignEmailHtml,
  newsletterConfirmationEmailHtml,
} from './email-templates';

describe('email templates', () => {
  it('shows the Oasis of Life logo and the RCCG emblem in every email as inline images', () => {
    for (const html of [
      authenticationEmailHtml(false, '123456'),
      newsletterConfirmationEmailHtml('https://example.test'),
      newsletterCampaignEmailHtml('<p>Hi</p>', 'https://example.test'),
    ]) {
      expect(html).toContain(`src='cid:${EMAIL_LOGO_CID}'`);
      expect(html).toContain("alt='RCCG logo'");
      expect(html).toContain(`src='cid:${EMAIL_OASIS_LOGO_CID}'`);
      const images = inlineImagesFor(html);
      expect(images.map((image) => image.cid)).toEqual([
        EMAIL_LOGO_CID,
        EMAIL_OASIS_LOGO_CID,
      ]);
      for (const image of images) {
        expect(image.contentType).toBe('image/png');
        // PNG signature
        expect(image.content.subarray(1, 4).toString()).toBe('PNG');
      }
    }
    expect(inlineImagesFor('<p>No logo</p>')).toEqual([]);
    expect(inlineImagesFor(undefined)).toEqual([]);
  });

  it('renders authentication codes in a responsive OOL email and escapes dynamic content', () => {
    const html = authenticationEmailHtml(true, '<123&>');

    expect(html).toContain('RCCG Oasis of Life');
    expect(html).toContain('Verify your email');
    expect(html).toContain('&lt;123&amp;&gt;');
    expect(html).toContain('It expires in 10 minutes.');
    expect(html).toMatch(/role=['"]presentation['"]/);
  });

  it('renders newsletter confirmation with an escaped link and the existing request warning', () => {
    const html = newsletterConfirmationEmailHtml(
      'https://example.test/confirm?a=1&b=2',
    );

    expect(html).toContain(
      'https://example.test/confirm?a&#x3D;1&amp;b&#x3D;2',
    );
    expect(html).toContain('Confirm your subscription');
    expect(html).toContain('This link works for 24 hours.');
  });

  it('keeps newsletter-authored HTML intact and escapes the unsubscribe URL', () => {
    const html = newsletterCampaignEmailHtml(
      '<h2>Sunday news</h2><p>Join us &amp; bring a friend.</p>',
      'https://example.test/unsubscribe?a=1&b=2',
    );

    expect(html).toContain(
      '<h2>Sunday news</h2><p>Join us &amp; bring a friend.</p>',
    );
    expect(html).toContain(
      'https://example.test/unsubscribe?a&#x3D;1&amp;b&#x3D;2',
    );
    expect(html).toContain('>Unsubscribe</a>');
  });

  it('supports dark mode', () => {
    const html = authenticationEmailHtml(true, '123456');
    expect(html).toContain("name='color-scheme' content='light dark'");
    expect(html).toContain('@media (prefers-color-scheme: dark)');
  });
});
