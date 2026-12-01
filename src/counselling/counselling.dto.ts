import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const number = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;

export class CreateCounsellingRequestDto {
  @ApiProperty({ maxLength: 320, format: 'email' })
  @Transform(trim)
  @IsEmail()
  @MaxLength(320)
  email: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @Transform(trim)
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name?: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  message: string;
}

export class ListCounsellingRequestsDto {
  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 2147483647 })
  @Transform(number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  offset = 0;

  @ApiPropertyOptional({ default: DEFAULT_PAGE_SIZE, minimum: 1, maximum: 100 })
  @Transform(number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = DEFAULT_PAGE_SIZE;
}
