import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ChildAgeBand, MemberGender } from '../generated/prisma/enums';
import {
  IsBoolean,
  IsEnum,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BIRTHDAY = /^\d{2}-\d{2}$/;

export class CreateChildDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  firstName: string;

  @IsString()
  @MinLength(1)
  @MaxLength(30)
  lastName: string;

  @ApiPropertyOptional({
    example: '05-14',
    description:
      'Their birthday, "MM-DD". Required unless an older app sends dateOfBirth.',
  })
  @ValidateIf((dto: CreateChildDto) => dto.dateOfBirth === undefined)
  @Matches(BIRTHDAY)
  birthday?: string;

  @ApiPropertyOptional({
    enum: ChildAgeBand,
    description:
      'Their age range. Required unless an older app sends dateOfBirth.',
  })
  @ValidateIf((dto: CreateChildDto) => dto.dateOfBirth === undefined)
  @IsEnum(ChildAgeBand)
  ageBand?: ChildAgeBand;

  @ApiPropertyOptional({
    enum: [MemberGender.MALE, MemberGender.FEMALE],
    description: 'Boy (MALE) or girl (FEMALE).',
  })
  @IsOptional()
  @IsIn([MemberGender.MALE, MemberGender.FEMALE])
  gender?: MemberGender;

  @ApiPropertyOptional({
    format: 'date',
    deprecated: true,
    description:
      'From older apps: kept only as a birthday and age range. Must be under 18 today.',
  })
  @IsOptional()
  @Matches(DATE)
  dateOfBirth?: string;

  @ApiPropertyOptional({
    description:
      'Show their birthday (day and month only) to the church, so members can celebrate them.',
  })
  @IsOptional()
  @IsBoolean()
  birthdayShared?: boolean;

  @ApiPropertyOptional({
    description:
      'Add your confirmed spouse as the child’s other parent too. Ignored if you have no spouse.',
  })
  @IsOptional()
  @IsBoolean()
  withSpouse?: boolean;
}

export class UpdateChildDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  firstName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  lastName?: string;

  @ApiPropertyOptional({ example: '05-14', description: '"MM-DD".' })
  @ValidateIf((_, value) => value !== undefined)
  @Matches(BIRTHDAY)
  birthday?: string;

  @ApiPropertyOptional({ enum: ChildAgeBand })
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(ChildAgeBand)
  ageBand?: ChildAgeBand;

  @ApiPropertyOptional({
    enum: [MemberGender.MALE, MemberGender.FEMALE],
    description: 'Boy (MALE) or girl (FEMALE).',
  })
  @IsOptional()
  @IsIn([MemberGender.MALE, MemberGender.FEMALE])
  gender?: MemberGender;

  @ApiPropertyOptional({
    format: 'date',
    deprecated: true,
    description: 'From older apps: kept only as a birthday and age range.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Matches(DATE)
  dateOfBirth?: string;

  @ApiPropertyOptional({
    description:
      'Show their birthday (day and month only) to the church, so members can celebrate them.',
  })
  @IsOptional()
  @IsBoolean()
  birthdayShared?: boolean;
}

export class AddGuardianDto {
  @ApiProperty({
    format: 'uuid',
    description: 'The member to add, e.g. the other parent.',
  })
  @IsUUID()
  memberId: string;
}

export class InviteChildDto {
  @ApiProperty({
    description: 'The email address the child will sign in with.',
  })
  @IsEmail()
  @MaxLength(320)
  email: string;
}

export class AdminChildQueryDto extends PageQueryDto() {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ChildBirthdayQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    maximum: 60,
    default: 30,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(60)
  days = 30;
}
