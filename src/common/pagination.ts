import { applyDecorators, BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Lists come in three styles, each with its query DTO and result helpers:
 *
 * - numbered pages (`page`, `pageSize`) for admin tables that show a total;
 * - offsets (`offset`, `limit`) for simple "load more" lists;
 * - cursors (`cursor`, `limit`) for feeds and walls, where new posts arrive
 *   between pages and an offset would repeat or skip them.
 *
 * Feature DTOs extend one of the query DTOs and add only their own filters.
 */

/** How many items a page holds unless the caller asks for a different number. */
export const DEFAULT_PAGE_SIZE = 25;

/** The largest page or limit anyone may ask for, unless an endpoint sets a lower one. */
export const MAX_PAGE_SIZE = 100;

/** Keeps `(page - 1) * pageSize` and `offset` inside a 32-bit integer for the database. */
const MAX_OFFSET = 2_147_483_647;
const MAX_PAGE = Math.floor(MAX_OFFSET / MAX_PAGE_SIZE);

type LimitOptions = {
  /** Most items a caller may ask for. Defaults to {@link MAX_PAGE_SIZE}. */
  max?: number;
  /** Items returned when the caller does not say. Defaults to {@link DEFAULT_PAGE_SIZE}. */
  default?: number;
};

/**
 * An optional whole number in the query string, such as `page` or `limit`,
 * between `min` (default 1) and `max`.
 */
export function IntQuery(options: {
  min?: number;
  max?: number;
  default?: number;
  description?: string;
}) {
  const min = options.min ?? 1;
  return applyDecorators(
    ApiPropertyOptional({
      type: 'integer',
      minimum: min,
      ...(options.max === undefined ? {} : { maximum: options.max }),
      ...(options.default === undefined ? {} : { default: options.default }),
      ...(options.description ? { description: options.description } : {}),
    }),
    IsOptional(),
    Type(() => Number),
    IsInt(),
    Min(min),
    ...(options.max === undefined ? [] : [Max(options.max)]),
  );
}

/** An optional opaque cursor in the query string, for "load more" lists. */
export function CursorQuery() {
  return applyDecorators(
    ApiPropertyOptional({ maxLength: 256 }),
    IsOptional(),
    IsString(),
    MaxLength(256),
  );
}

// Query DTOs

/** `?page=` for lists whose page size the server fixes. */
export class PageNumberQueryDto {
  @IntQuery({ max: MAX_PAGE, default: 1 })
  page = 1;
}

/** `?page=&pageSize=` for numbered pages. */
export function PageQueryDto(options: LimitOptions = {}) {
  const size = options.default ?? DEFAULT_PAGE_SIZE;
  class PageQuery extends PageNumberQueryDto {
    @IntQuery({ max: options.max ?? MAX_PAGE_SIZE, default: size })
    pageSize = size;
  }
  return PageQuery;
}

/** `?offset=&limit=` for "load more" lists that count from the start. */
export function OffsetQueryDto(options: LimitOptions = {}) {
  const size = options.default ?? DEFAULT_PAGE_SIZE;
  class OffsetQuery {
    @IntQuery({ min: 0, max: MAX_OFFSET, default: 0 })
    offset = 0;

    @IntQuery({ max: options.max ?? MAX_PAGE_SIZE, default: size })
    limit = size;
  }
  return OffsetQuery;
}

/** `?cursor=&limit=` for "load more" lists that continue after the last item. */
export function CursorQueryDto(options: LimitOptions = {}) {
  const size = options.default ?? DEFAULT_PAGE_SIZE;
  class CursorPageQuery {
    @CursorQuery()
    cursor?: string;

    @IntQuery({ max: options.max ?? MAX_PAGE_SIZE, default: size })
    limit?: number = size;
  }
  return CursorPageQuery;
}

// Results

/** Prisma `skip` and `take` for a numbered page. */
export function pageWindow({
  page,
  pageSize,
}: {
  page: number;
  pageSize: number;
}) {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

/** A numbered page: its items, the total and how many pages there are. */
export function pageResult<T>(
  data: T[],
  total: number,
  { page, pageSize }: { page: number; pageSize: number },
) {
  return {
    data,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

/** Prisma `skip` and `take` for an offset page, with one extra row to tell whether there is more. */
export function offsetWindow({
  offset,
  limit,
}: {
  offset: number;
  limit: number;
}) {
  return { skip: offset, take: limit + 1 };
}

/** Trims the extra row from {@link offsetWindow} and says where the next page starts. */
export function offsetResult<T>(
  rows: T[],
  { offset, limit }: { offset: number; limit: number },
) {
  return {
    items: rows.slice(0, limit),
    nextOffset: rows.length > limit ? offset + limit : null,
  };
}

/**
 * Splits rows fetched with `take: limit + 1` into this page and the cursor
 * for the next, made from the page's last item.
 */
export function cursorResult<T>(
  rows: T[],
  limit: number,
  cursorOf: (last: T) => string,
) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last ? cursorOf(last) : null,
  };
}

// Cursors

/** An opaque cursor: the fields a list sorts by, as base64url JSON. */
export function encodeCursor(value: Record<string, unknown>) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/**
 * Reads a cursor made by {@link encodeCursor}. `read` checks its fields and
 * returns null when they are wrong; any bad cursor is a 400.
 */
export function decodeCursor<T>(
  token: string,
  read: (value: Record<string, unknown>) => T | null,
): T {
  let cursor: T | null = null;
  try {
    const value: unknown = JSON.parse(
      Buffer.from(token, 'base64url').toString('utf8'),
    );
    if (value && typeof value === 'object' && !Array.isArray(value))
      cursor = read(value as Record<string, unknown>);
  } catch {
    // Not base64url JSON.
  }
  if (cursor === null) throw new BadRequestException('Invalid cursor');
  return cursor;
}

/** The usual cursor: newest (or oldest) first, with the id breaking ties. */
export type TimeCursor = { createdAt: Date; id: string };

export function encodeTimeCursor({ createdAt, id }: TimeCursor) {
  return encodeCursor({ createdAt: createdAt.toISOString(), id });
}

export function decodeTimeCursor(token: string): TimeCursor {
  return decodeCursor(token, ({ createdAt, id }) => {
    if (typeof createdAt !== 'string' || typeof id !== 'string' || !id)
      return null;
    const date = new Date(createdAt);
    return Number.isNaN(date.getTime()) ? null : { createdAt: date, id };
  });
}

/** A Prisma filter for the rows after a time cursor: `older` for newest-first lists, `newer` for oldest-first. */
export function afterTimeCursor(
  { createdAt, id }: TimeCursor,
  direction: 'older' | 'newer',
) {
  const older = direction === 'older';
  return {
    OR: [
      { createdAt: older ? { lt: createdAt } : { gt: createdAt } },
      { createdAt, id: older ? { lt: id } : { gt: id } },
    ],
  };
}
