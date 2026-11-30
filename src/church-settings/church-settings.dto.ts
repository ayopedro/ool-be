import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export const BANNER_TONES = ['info', 'celebration', 'urgent'] as const;
export const BANNER_AUDIENCES = ['everyone', 'members'] as const;

export class GivingAccountDto {
  @ApiProperty({ maxLength: 80, example: 'Tithes and offerings' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(80)
  label: string;

  @ApiProperty({ maxLength: 120 })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  accountName: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  bank?: string | null;

  @ApiPropertyOptional({ maxLength: 20, example: '12-34-56' })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  sortCode?: string | null;

  @ApiPropertyOptional({ maxLength: 34 })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(34)
  accountNumber?: string | null;

  @ApiPropertyOptional({
    maxLength: 60,
    description: 'Suggested payment reference.',
  })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(60)
  reference?: string | null;

  @ApiPropertyOptional({ maxLength: 300 })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

/**
 * A reason for giving (tithe, offering, building fund…). It can have an online payment link,
 * such as a Barclaycard Pay by Link or Stripe Payment Link where people choose the amount, and a
 * reference to use for bank transfers.
 */
export class GivingReasonDto {
  @ApiProperty({ maxLength: 80, example: 'Tithe' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(80)
  label: string;

  @ApiPropertyOptional({ maxLength: 160 })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(160)
  description?: string | null;

  @ApiPropertyOptional({ maxLength: 500, example: 'https://…' })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^https:\/\/[^\s]+$/, { message: 'Use a full https:// link' })
  url?: string | null;

  @ApiPropertyOptional({ maxLength: 18, example: 'TITHE' })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(18)
  reference?: string | null;
}

export class ChurchSettingsDto {
  @ApiPropertyOptional({ maxLength: 30, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @Matches(/^\+?[\d\s()-]{6,30}$/, {
    message: 'Enter a phone number using digits, spaces and +',
  })
  intercessorPhone?: string | null;

  @ApiPropertyOptional({ maxLength: 30, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @Matches(/^\+?[\d\s()-]{6,30}$/, {
    message: 'Enter a phone number using digits, spaces and +',
  })
  churchPhone?: string | null;

  @ApiPropertyOptional({ maxLength: 30, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @Matches(/^\+?[\d\s()-]{6,30}$/, {
    message: 'Enter a phone number using digits, spaces and +',
  })
  carePhone?: string | null;

  @ApiPropertyOptional({ type: [GivingReasonDto], default: [] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => GivingReasonDto)
  givingReasons?: GivingReasonDto[];

  @ApiProperty({ type: [GivingAccountDto] })
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => GivingAccountDto)
  givingAccounts: GivingAccountDto[];

  @ApiProperty()
  @IsBoolean()
  bannerEnabled: boolean;

  @ApiPropertyOptional({ maxLength: 280, nullable: true })
  @Transform(trimOrNull)
  @ValidateIf(
    (dto: ChurchSettingsDto) => dto.bannerEnabled || dto.bannerMessage != null,
  )
  @IsString()
  @Matches(/\S/, { message: 'Write the banner message' })
  @MaxLength(280)
  bannerMessage?: string | null;

  @ApiProperty({ enum: BANNER_TONES })
  @IsIn(BANNER_TONES)
  bannerTone: (typeof BANNER_TONES)[number];

  @ApiProperty({ enum: BANNER_AUDIENCES })
  @IsIn(BANNER_AUDIENCES)
  bannerAudience: (typeof BANNER_AUDIENCES)[number];

  @ApiPropertyOptional({
    maxLength: 500,
    nullable: true,
    description: 'A page on this site (starting with /) or an https link.',
  })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^(\/(?!\/)|https:\/\/)/, {
    message: 'Use a page on this site (starting with /) or an https link',
  })
  bannerLinkUrl?: string | null;

  @ApiPropertyOptional({ maxLength: 40, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  bannerLinkLabel?: string | null;
}
