import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OffsetQueryDto } from '../common/pagination';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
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

export class ListCounsellingRequestsDto extends OffsetQueryDto() {}
