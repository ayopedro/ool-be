import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};
const trimAll = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;

export class ChurchServiceDto {
  @ApiProperty({ maxLength: 60, example: 'Sunday Services' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(60)
  name: string;

  @ApiProperty({ maxLength: 40, example: 'Sundays' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(40)
  day: string;

  @ApiProperty({ type: [String], example: ['9:00am - 10:45am'] })
  @Transform(trimAll)
  @IsArray()
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @Matches(/\S/, { each: true })
  @MaxLength(40, { each: true })
  times: string[];

  @ApiProperty({ description: 'Also livestreamed.' })
  @IsBoolean()
  online: boolean;

  @ApiPropertyOptional({ maxLength: 120 })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  note?: string | null;
}

export class ChurchProfileDto {
  @ApiProperty({ maxLength: 60, example: 'Oasis of Life' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(60)
  name: string;

  @ApiProperty({ maxLength: 100, example: 'RCCG Oasis of Life' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  formalName: string;

  @ApiPropertyOptional({ maxLength: 100, example: 'Oasis of Life Centre' })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  venueName?: string | null;

  @ApiProperty({ maxLength: 120, example: '118-120 Lodge Road' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  streetAddress: string;

  @ApiProperty({ maxLength: 60, example: 'Southampton' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(60)
  town: string;

  @ApiProperty({ maxLength: 12, example: 'SO14 6QS' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(12)
  postcode: string;

  @ApiPropertyOptional({ maxLength: 254 })
  @Transform(trimOrNull)
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'A map link. Left out, one is made from the address.',
  })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^https:\/\/[^\s]+$/, { message: 'Use a full https:// link' })
  mapUrl?: string | null;

  @ApiPropertyOptional({ example: 2006 })
  @IsOptional()
  @IsInt()
  @Min(1800)
  @Max(2100)
  foundedYear?: number | null;

  @ApiProperty({ type: [ChurchServiceDto] })
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => ChurchServiceDto)
  services: ChurchServiceDto[];
}
