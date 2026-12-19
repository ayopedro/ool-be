import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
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

export class CreateChildDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  firstName: string;

  @IsString()
  @MinLength(1)
  @MaxLength(30)
  lastName: string;

  @ApiProperty({ format: 'date', description: 'Must be under 18 today.' })
  @Matches(DATE)
  dateOfBirth: string;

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

  @ApiPropertyOptional({ format: 'date' })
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
