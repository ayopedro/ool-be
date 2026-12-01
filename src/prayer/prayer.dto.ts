import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const emptyToUndefined = ({ value }: { value: unknown }) => {
  const trimmed = typeof value === 'string' ? value.trim() : value;
  return trimmed === '' ? undefined : trimmed;
};
const number = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;

export class CreatePrayerRequestDto {
  @ApiProperty({ maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  message: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @Transform(emptyToUndefined)
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({
    maxLength: 320,
    format: 'email',
    description:
      'Shown to the intercessors team so they can follow up, unless the request is anonymous.',
  })
  @Transform(emptyToUndefined)
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsEmail()
  @MaxLength(320)
  email?: string;

  @ApiPropertyOptional({
    description: 'Hide the name on the prayer wall.',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isAnonymous?: boolean;

  @ApiPropertyOptional({
    description: 'Spam trap. Must be left empty.',
    maxLength: 0,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}

export class ListPrayerRequestsDto {
  @ApiPropertyOptional({
    enum: ['open', 'prayed'],
    default: 'open',
    description:
      'Open: requests you have not prayed for yet. Prayed: requests you have marked as prayed for.',
  })
  @IsOptional()
  @IsIn(['open', 'prayed'])
  status: 'open' | 'prayed' = 'open';

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @Transform(number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  offset = 0;

  @ApiPropertyOptional({ default: DEFAULT_PAGE_SIZE, minimum: 1, maximum: 50 })
  @Transform(number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = DEFAULT_PAGE_SIZE;
}
