import { describe, expect, it } from 'vitest';
import { rawMessage } from './ses-provider';

describe('SES raw message', () => {
  it('builds MIME with the headers, both bodies and attachments', async () => {
    const raw = (
      await rawMessage('Oasis of Life <info@example.org>', {
        to: 'ada@example.org',
        subject: 'Hello',
        text: 'Plain',
        html: '<p>Rich</p>',
        headers: { 'List-Unsubscribe': '<https://example.org/u>' },
        attachments: [
          {
            filename: 'event.ics',
            content: Buffer.from('BEGIN:VCALENDAR'),
            contentType: 'text/calendar',
          },
        ],
      })
    ).toString();
    expect(raw).toContain('To: ada@example.org');
    expect(raw).toContain('Subject: Hello');
    expect(raw).toContain('List-Unsubscribe: <https://example.org/u>');
    expect(raw).toContain('text/plain');
    expect(raw).toContain('text/html');
    expect(raw).toContain('event.ics');
  });
});
