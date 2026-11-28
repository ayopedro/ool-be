import { describe, expect, it } from 'vitest';
import {
  authenticationEmailHtml,
  newsletterCampaignEmailHtml,
  newsletterConfirmationEmailHtml,
} from './email-templates';

describe('email templates', () => {
  it('renders authentication codes in a responsive OOL email and escapes dynamic content', () => {
    const html = authenticationEmailHtml(true, '<123&>');

    expect(html).toContain('RCCG Oasis of Life');
    expect(html).toContain('Verify your email');
    expect(html).toContain('&lt;123&amp;&gt;');
    expect(html).toContain('It expires 10 minutes after it was generated.');
    expect(html).toMatch(/role=['"]presentation['"]/);
  });

  it('renders newsletter confirmation with an escaped link and the existing request warning', () => {
    const html = newsletterConfirmationEmailHtml(
      'https://example.test/confirm?a=1&b=2',
    );

    expect(html).toContain(
      'https://example.test/confirm?a&#x3D;1&amp;b&#x3D;2',
    );
    expect(html).toMatch(
      /Confirm your newsletter subscription within 24\s+hours:/,
    );
    expect(html).toContain('If you did not request this, ignore this email.');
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
});
