import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import {
  afterTimeCursor,
  CursorQueryDto,
  cursorResult,
  decodeCursor,
  decodeTimeCursor,
  DEFAULT_PAGE_SIZE,
  encodeCursor,
  encodeTimeCursor,
  OffsetQueryDto,
  offsetResult,
  offsetWindow,
  PageQueryDto,
  pageResult,
  pageWindow,
} from './pagination';

const errors = <T extends object>(type: new () => T, query: object) =>
  validateSync(plainToInstance(type, query)).map((error) => error.property);

describe('pagination query DTOs', () => {
  it('fills in defaults', () => {
    expect(plainToInstance(PageQueryDto(), {})).toMatchObject({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    });
    expect(plainToInstance(OffsetQueryDto({ default: 24 }), {})).toMatchObject({
      offset: 0,
      limit: 24,
    });
    expect(plainToInstance(CursorQueryDto(), {})).toMatchObject({
      limit: DEFAULT_PAGE_SIZE,
    });
  });

  it('reads numbers from the query string and enforces the limits', () => {
    const Page = PageQueryDto({ max: 50 });
    expect(plainToInstance(Page, { page: '3', pageSize: '10' })).toMatchObject({
      page: 3,
      pageSize: 10,
    });
    expect(errors(Page, { pageSize: '51' })).toEqual(['pageSize']);
    expect(errors(Page, { page: '0' })).toEqual(['page']);
    expect(errors(OffsetQueryDto(), { offset: '-1', limit: '101' })).toEqual([
      'offset',
      'limit',
    ]);
    expect(errors(CursorQueryDto(), { cursor: 'x'.repeat(257) })).toEqual([
      'cursor',
    ]);
  });
});

describe('pagination results', () => {
  it('builds numbered pages', () => {
    expect(pageWindow({ page: 3, pageSize: 10 })).toEqual({
      skip: 20,
      take: 10,
    });
    expect(pageResult(['a'], 21, { page: 3, pageSize: 10 })).toEqual({
      data: ['a'],
      total: 21,
      page: 3,
      pageSize: 10,
      totalPages: 3,
    });
  });

  it('trims the extra row of an offset page', () => {
    expect(offsetWindow({ offset: 4, limit: 2 })).toEqual({ skip: 4, take: 3 });
    expect(offsetResult([1, 2, 3], { offset: 4, limit: 2 })).toEqual({
      items: [1, 2],
      nextOffset: 6,
    });
    expect(offsetResult([1], { offset: 4, limit: 2 })).toEqual({
      items: [1],
      nextOffset: null,
    });
  });

  it('makes the next cursor from the last item kept', () => {
    const cursorOf = (last: number) => `after-${last}`;
    expect(cursorResult([1, 2, 3], 2, cursorOf)).toEqual({
      items: [1, 2],
      nextCursor: 'after-2',
    });
    expect(cursorResult([1, 2], 2, cursorOf)).toEqual({
      items: [1, 2],
      nextCursor: null,
    });
  });
});

describe('cursors', () => {
  const cursor = { createdAt: new Date('2026-11-29T10:00:00Z'), id: 'abc' };

  it('round-trips time cursors', () => {
    expect(decodeTimeCursor(encodeTimeCursor(cursor))).toEqual(cursor);
  });

  it.each([
    'not-a-cursor',
    encodeCursor({ createdAt: 'nope', id: 'x' }),
    encodeCursor({ createdAt: '2026-11-29T10:00:00Z' }),
    Buffer.from('[1]').toString('base64url'),
  ])('rejects %s with a 400', (token) => {
    expect(() => decodeTimeCursor(token)).toThrow(BadRequestException);
  });

  it('lets a list check its own cursor fields', () => {
    const read = ({ name }: Record<string, unknown>) =>
      typeof name === 'string' ? { name } : null;
    expect(decodeCursor(encodeCursor({ name: 'Ada' }), read)).toEqual({
      name: 'Ada',
    });
    expect(() => decodeCursor(encodeCursor({ name: 1 }), read)).toThrow(
      BadRequestException,
    );
  });

  it('filters for rows after a cursor in either direction', () => {
    expect(afterTimeCursor(cursor, 'older')).toEqual({
      OR: [
        { createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: 'abc' } },
      ],
    });
    expect(afterTimeCursor(cursor, 'newer').OR[1]).toEqual({
      createdAt: cursor.createdAt,
      id: { gt: 'abc' },
    });
  });
});
