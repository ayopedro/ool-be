import { applyDecorators } from '@nestjs/common';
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

/** How many items a page holds unless the caller asks for a different number. */
export const DEFAULT_PAGE_SIZE = 25;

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
