import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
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
import { HelpOfferType, HelpRequestStatus } from '../generated/prisma/enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const emptyToNull = ({ value }: { value: unknown }) => {
  const trimmed = typeof value === 'string' ? value.trim() : value;
  return trimmed === '' ? null : trimmed;
};
const number = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;

export class OfferDto {
  @ApiProperty({ enum: HelpOfferType })
  @IsEnum(HelpOfferType)
  type: HelpOfferType;

  @ApiProperty({ maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  title: string;

  @ApiProperty({ maxLength: 60 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(60)
  category: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  description: string;

  @ApiPropertyOptional({
    maxLength: 120,
    nullable: true,
    description: 'A general area only, never a full address.',
  })
  @Transform(emptyToNull)
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(120)
  location?: string | null;

  @ApiPropertyOptional({ maxLength: 60, nullable: true })
  @Transform(emptyToNull)
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(60)
  roomPrice?: string | null;

  @ApiPropertyOptional({ maxLength: 120, nullable: true })
  @Transform(emptyToNull)
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(120)
  roomAvailability?: string | null;

  @ApiPropertyOptional({ type: [String], maxItems: 4 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @MaxLength(2048, { each: true })
  photos?: string[];
}

export class InterestDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @Transform(emptyToNull)
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(500)
  message?: string | null;
}

export class HelpRequestDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  title: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  details: string;
}

export class ListOffersDto {
  @ApiPropertyOptional({ enum: HelpOfferType })
  @IsOptional()
  @IsEnum(HelpOfferType)
  type?: HelpOfferType;

  @ApiPropertyOptional({ maxLength: 100 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    maxLength: 60,
    description:
      'Only offers in this category (as listed by GET help-bank/categories).',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @Transform(number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  offset = 0;

  @ApiPropertyOptional({ default: 24, minimum: 1, maximum: 48 })
  @Transform(number)
  @IsInt()
  @Min(1)
  @Max(48)
  limit = 24;
}

export class ReviewListDto {
  @ApiPropertyOptional({
    enum: ['PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'DECLINED', 'CLOSED'],
    default: 'PENDING',
  })
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'DECLINED', 'CLOSED'])
  status: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED' | 'DECLINED' | 'CLOSED' =
    'PENDING';
}

export class ReviewDecisionDto {
  @ApiProperty({ enum: ['APPROVED', 'CHANGES_REQUESTED', 'DECLINED'] })
  @IsIn(['APPROVED', 'CHANGES_REQUESTED', 'DECLINED'])
  decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'DECLINED';

  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Shown to the person who shared the offer.',
  })
  @Transform(emptyToNull)
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class RequestListDto {
  @ApiPropertyOptional({ enum: HelpRequestStatus })
  @IsOptional()
  @IsEnum(HelpRequestStatus)
  status?: HelpRequestStatus;
}

export class RequestStatusDto {
  @ApiProperty({ enum: HelpRequestStatus })
  @IsEnum(HelpRequestStatus)
  status: HelpRequestStatus;
}
