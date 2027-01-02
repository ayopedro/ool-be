import { describe, expect, it } from 'vitest';
import { searchParts, searchWhere } from './member-search';

describe('member search', () => {
  it('treats hyphens and apostrophes as breaks between name parts', () => {
    expect(searchParts('Mary Carter-Hughes')).toEqual([
      'Mary',
      'Carter',
      'Hughes',
    ]);
    expect(searchParts('Carter Hughes')).toEqual(['Carter', 'Hughes']);
    expect(searchParts("O'Brien")).toEqual(['O', 'Brien']);
    expect(searchParts('O’Brien')).toEqual(['O', 'Brien']);
  });

  it('needs every part in the first or last name', () => {
    const where = searchWhere('Carter-Hughes', false);
    expect(where).toEqual({
      OR: [
        {
          AND: ['Carter', 'Hughes'].map((part) => ({
            OR: [
              { firstName: { contains: part, mode: 'insensitive' } },
              { lastName: { contains: part, mode: 'insensitive' } },
            ],
          })),
        },
      ],
    });
  });

  it('searches emails for admins only, with the whole term', () => {
    expect(JSON.stringify(searchWhere('ruth@example.com', true))).toContain(
      '"contains":"ruth@example.com"',
    );
    expect(
      JSON.stringify(searchWhere('ruth@example.com', false)),
    ).not.toContain('email');
  });

  it('matches everyone for an empty search', () => {
    expect(searchWhere('  ', false)).toEqual({});
  });
});
