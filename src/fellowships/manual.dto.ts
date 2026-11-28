import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ManualLessonQueryDto {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 9998 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(9998)
  startYear?: number;
}

export class CreateManualLessonDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  title: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(50000)
  content: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 9998 })
  @IsInt()
  @Min(1)
  @Max(9998)
  startYear: number;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 2147483647 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  position: number;
}

export class UpdateManualLessonDto extends PartialType(CreateManualLessonDto, {
  skipNullProperties: false,
}) {}
