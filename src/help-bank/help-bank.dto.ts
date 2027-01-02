import { Transform } from 'class-transformer';
import {
  IsInt,
  IsUUID,
  Max,
  Min,
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  HelpContactMethod,
  HelpOfferType,
  HelpRequestStatus,
} from '../generated/prisma/enums';
import { OffsetQueryDto } from '../common/pagination';
import { MAX_ITEM_PRICE_PENCE } from './help-bank-policy';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const emptyToNull = ({ value }: { value: unknown }) => {
  const trimmed = typeof value === 'string' ? value.trim() : value;
  return trimmed === '' ? null : trimmed;
};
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

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    maximum: MAX_ITEM_PRICE_PENCE,
    nullable: true,
    description:
      'Items only, and required for them: the price in pence, 0 for free.',
  })
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_ITEM_PRICE_PENCE)
  itemPricePence?: number | null;

  @ApiPropertyOptional({
    enum: HelpContactMethod,
    default: HelpContactMethod.EMAIL,
    description:
      'How people who show interest get in touch: your account email, or WhatsApp. Either is shown only to them.',
  })
  @IsOptional()
  @IsEnum(HelpContactMethod)
  contactMethod?: HelpContactMethod;

  @ApiPropertyOptional({
    type: 'string',
    nullable: true,
    maxLength: 32,
    example: '+44 7700 900123',
    description:
      'Required for WhatsApp: the number with its country code. Shown only to people who show interest.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  whatsappNumber?: string | null;

  @ApiPropertyOptional({
    maxLength: 60,
    nullable: true,
    description:
      'Services and rooms, and required for them: the price in words, as it can vary, such as "£15–£25 an hour", "From £450 a month" or "Free".',
  })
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

export class HandoverDto {
  @ApiPropertyOptional({
    type: 'string',
    format: 'uuid',
    nullable: true,
    description:
      'Someone who showed interest, or null (or left out) for someone outside the Help Bank.',
  })
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsUUID()
  recipientUserId?: string | null;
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

export class ListOffersDto extends OffsetQueryDto({ max: 48, default: 24 }) {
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
}

export class ReviewListDto {
  @ApiPropertyOptional({
    enum: [
      'PENDING',
      'APPROVED',
      'CHANGES_REQUESTED',
      'DECLINED',
      'CLOSED',
      'TAKEN',
    ],
    default: 'PENDING',
  })
  @IsOptional()
  @IsIn([
    'PENDING',
    'APPROVED',
    'CHANGES_REQUESTED',
    'DECLINED',
    'CLOSED',
    'TAKEN',
  ])
  status:
    | 'PENDING'
    | 'APPROVED'
    | 'CHANGES_REQUESTED'
    | 'DECLINED'
    | 'CLOSED'
    | 'TAKEN' = 'PENDING';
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
