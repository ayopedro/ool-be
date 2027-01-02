import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RequestSpouseDto {
  @ApiProperty({ format: 'uuid', description: 'The member to ask.' })
  @IsUUID()
  memberId: string;
}

export class SpouseWithoutAccountDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  firstName: string;

  @IsString()
  @MinLength(1)
  @MaxLength(30)
  lastName: string;

  @ApiPropertyOptional({
    description:
      'Seen only by you. When it signs up, they get your spouse request; if it already has an account, they get it now.',
  })
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;
}
