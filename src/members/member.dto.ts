import { Transform, Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Matches,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { MemberGender } from '../generated/prisma/enums';
import { normalizePhoneNumber } from './phone-number';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

export enum MemberStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export class DeleteOwnAccountDto {
  @ApiPropertyOptional({
    description: 'Required for accounts that sign in with a password.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  password?: string;
}

export class MemberQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 100,
    default: DEFAULT_PAGE_SIZE,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = DEFAULT_PAGE_SIZE;
}

export const MEMBER_SORTS = [
  'last-name',
  'first-name',
  'name-desc',
  'recent-login',
  'least-recent-login',
] as const;
export type MemberSort = (typeof MEMBER_SORTS)[number];

export class AdminMemberQueryDto extends MemberQueryDto {
  @IsOptional()
  @IsEnum(MemberStatus)
  status?: MemberStatus;

  @ApiPropertyOptional({ enum: MEMBER_SORTS, default: 'last-name' })
  @IsOptional()
  @IsIn(MEMBER_SORTS)
  sort?: MemberSort;
}

export class UpdateMemberDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Valid international or UK national number, stored in E.164 format. Null clears it.',
    maxLength: 40,
  })
  @Transform(
    ({ value }: { value: unknown }) => normalizePhoneNumber(value) ?? value,
  )
  @IsOptional()
  @ValidateBy({
    name: 'isPhoneNumber',
    validator: {
      validate: (value: unknown) => normalizePhoneNumber(value) !== undefined,
      defaultMessage: () => 'phone must be a valid phone number',
    },
  })
  phone?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(MemberGender)
  gender?: MemberGender;
}

export class UpdateMemberDatesDto {
  @ApiPropertyOptional({
    nullable: true,
    format: 'date',
    description:
      'A valid past or current date. Members cannot change it once set.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateOfBirth?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date',
    description:
      'A valid past or current date. Members cannot change it once set.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  weddingDate?: string | null;
}

export class UpdateOwnMemberDto extends UpdateMemberDto {
  @ApiPropertyOptional({
    nullable: true,
    format: 'date',
    description:
      'A valid past or current date. Members cannot change it once set.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateOfBirth?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    format: 'date',
    description:
      'A valid past or current date. Members cannot change it once set.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  weddingDate?: string | null;

  @ApiPropertyOptional({
    deprecated: true,
    description:
      'No longer used: every age band counts towards the anonymous statistics. Accepted and ignored so older clients keep working.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  ageVisible?: boolean;

  @ApiPropertyOptional({
    description:
      "Show this member's birthday and wedding anniversary (day and month only) to other members.",
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  celebrationsVisible?: boolean;

  @ApiPropertyOptional({
    description: 'Show this member’s email address to other members.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  emailVisible?: boolean;

  @ApiPropertyOptional({
    description: 'Show this member’s phone number to other members.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  phoneVisible?: boolean;
}

export class CelebrationQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    maximum: 31,
    default: 14,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(31)
  days = 14;

  @ApiPropertyOptional({
    format: 'date',
    description:
      "The caller's local date. Used only when within a day of the server date.",
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;
}

export class UpdateSuspensionDto {
  @IsBoolean()
  isSuspended: boolean;
}
