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
import { AgeBand, MemberGender } from '../generated/prisma/enums';
import { normalizePhoneNumber } from './phone-number';
import { PageQueryDto } from '../common/pagination';
import { MEMBER_TITLES } from './member-name';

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

export class MemberQueryDto extends PageQueryDto() {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export const MEMBER_SORTS = [
  'first-name',
  'first-name-desc',
  'last-name',
  'name-desc',
  'recent-login',
  'least-recent-login',
] as const;
export type MemberSort = (typeof MEMBER_SORTS)[number];

export class AdminMemberQueryDto extends MemberQueryDto {
  @IsOptional()
  @IsEnum(MemberStatus)
  status?: MemberStatus;

  @ApiPropertyOptional({ enum: MEMBER_SORTS, default: 'first-name' })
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
  weddingDate?: string | null;
}

export class UpdateOwnMemberDto extends UpdateMemberDto {
  @ApiPropertyOptional({
    nullable: true,
    enum: MEMBER_TITLES,
    description: 'The title the member chose from the list, or null for none.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsIn(MEMBER_TITLES, { message: 'Choose a title from the list' })
  title?: string | null;

  @ApiPropertyOptional({
    description:
      'Show the title with their name across Oasis Connect. Only possible with a title: removing the title turns it off.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  addressByTitle?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 300,
    example: 'Mum of two, choir alto and lover of a good cup of tea.',
    description:
      'A few words about themselves, shown on their profile. Empty or null removes it.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(300, { message: 'Keep your bio to 300 characters' })
  bio?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 80,
    example: 'Nurse',
    description:
      'What they do for a living. Other members see it only with occupationVisible. Empty or null removes it.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(80, { message: 'Keep your occupation to 80 characters' })
  occupation?: string | null;

  @ApiPropertyOptional({
    example: '03-14',
    description:
      'Day and month as MM-DD, for birthday celebrations. No year is stored. ' +
      'Required: it can be changed but not removed (null is refused).',
  })
  @IsOptional()
  @Matches(/^\d{2}-\d{2}$/)
  birthday?: string | null;

  @ApiPropertyOptional({
    enum: AgeBand,
    description:
      "The member's age range, for the church's anonymous statistics. UNDER_18 means 15 to 17. " +
      'Required: it can be changed but not removed (null is refused).',
  })
  @IsOptional()
  @IsEnum(AgeBand)
  ageBand?: AgeBand | null;

  @ApiPropertyOptional({
    deprecated: true,
    nullable: true,
    format: 'date',
    description:
      'Use birthday and ageBand. From a full date only the day, month and age range are kept; the year is not stored.',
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

  @ApiPropertyOptional({
    description: 'Show this member’s occupation to other members.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  occupationVisible?: boolean;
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
