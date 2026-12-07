import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { NewcomerStatus } from '../generated/prisma/client';
import { StrongPassword } from '../auth/password-policy';
import { DEFAULT_PAGE_SIZE, IntQuery } from '../common/pagination';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** What new members can tick when they tell us about themselves. */
export const NEWCOMER_INTERESTS = [
  'join-a-group',
  'serve-in-a-department',
  'house-fellowship',
  'membership-class',
  'baptism',
  'prayer',
  'counselling',
  'meet-a-pastor',
] as const;

export class NewcomerDetailsDto {
  @ApiProperty({ maxLength: 100 })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  firstName: string;

  @ApiProperty({ maxLength: 100 })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  lastName: string;

  @ApiPropertyOptional({ maxLength: 254, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({ maxLength: 40, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @Matches(/^\+?[\d\s()-]{6,40}$/, {
    message: 'Enter a phone number using digits, spaces and +',
  })
  phone?: string | null;

  @ApiPropertyOptional({ maxLength: 120, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  area?: string | null;

  @ApiPropertyOptional({ maxLength: 120, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  heardFrom?: string | null;

  @ApiPropertyOptional({ enum: NEWCOMER_INTERESTS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(NEWCOMER_INTERESTS.length)
  @IsIn(NEWCOMER_INTERESTS, { each: true })
  interests?: string[];

  @ApiPropertyOptional({ maxLength: 2000, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  prayerRequest?: string | null;

  @ApiPropertyOptional({ maxLength: 2000, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  wantsVisit?: boolean;

  @ApiPropertyOptional({
    default: false,
    description:
      'Create a member account and email a link to finish it. Needs an email address.',
  })
  @IsOptional()
  @IsBoolean()
  createAccount?: boolean;

  @ApiPropertyOptional({
    description:
      'They agree to the church keeping these details to follow up, as the privacy policy explains. Needed on the website form.',
  })
  @IsOptional()
  @IsBoolean()
  consent?: boolean;
}

/** The website form, which also needs `consent`. */
export class PublicNewcomerDto extends NewcomerDetailsDto {
  @ApiPropertyOptional({ description: 'Spam trap. Must be left empty.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}

export class UpdateNewcomerDto {
  @ApiPropertyOptional({ enum: NewcomerStatus })
  @IsOptional()
  @IsEnum(NewcomerStatus)
  status?: NewcomerStatus;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  assignedToUserId?: string | null;

  @ApiPropertyOptional({ maxLength: 40, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @Matches(/^\+?[\d\s()-]{6,40}$/, {
    message: 'Enter a phone number using digits, spaces and +',
  })
  phone?: string | null;

  @ApiPropertyOptional({ maxLength: 254, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;
}

export class NewcomerNoteDto {
  @ApiProperty({ maxLength: 2000 })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  body: string;
}

export class NewcomerQueryDto {
  @ApiPropertyOptional({ enum: NewcomerStatus })
  @IsOptional()
  @IsEnum(NewcomerStatus)
  status?: NewcomerStatus;

  @ApiPropertyOptional({ maxLength: 100 })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ description: 'Only people assigned to me.' })
  @IsOptional()
  @Transform(
    ({ value }: { value: unknown }) => value === 'true' || value === true,
  )
  @IsBoolean()
  mine?: boolean;

  @IntQuery({ default: 1 })
  page = 1;

  @IntQuery({ max: 50, default: DEFAULT_PAGE_SIZE })
  pageSize = DEFAULT_PAGE_SIZE;
}

export class AcceptInviteDto {
  @StrongPassword()
  password: string;
}
