import { describe, expect, it } from 'vitest';
import { maskEmails, maskEmailText } from './mask-emails';

describe('maskEmails', () => {
  it('keeps the first letters and the ending of each address', () => {
    expect(
      maskEmailText('Sent to Jane.Doe+x@mail.example.co.uk and b@c.io'),
    ).toBe('Sent to J***@m***.uk and b***@c***.io');
  });

  it('masks strings inside objects, arrays and errors', () => {
    const error = new Error('No member for jane@example.com');
    const masked = maskEmails({
      body: { email: 'jane@example.com', list: ['tom@example.org'] },
      count: 2,
      error,
    }) as { body: unknown; count: number; error: Error };
    expect(masked.body).toEqual({
      email: 'j***@e***.com',
      list: ['t***@e***.org'],
    });
    expect(masked.count).toBe(2);
    expect(masked.error.message).toBe('No member for j***@e***.com');
    expect(masked.error.stack).not.toContain('jane@example.com');
    expect(error.message).toBe('No member for jane@example.com');
  });

  it('leaves text without addresses alone', () => {
    expect(maskEmails('GET /members/:id 200')).toBe('GET /members/:id 200');
    const date = new Date(0);
    expect(maskEmails(date)).toBe(date);
  });
});
