import { PartialType } from '@nestjs/swagger';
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

  @IsInt()
  @Min(1)
  @Max(9998)
  startYear: number;

  @IsInt()
  @Min(0)
  @Max(2147483647)
  position: number;
}

export class UpdateManualLessonDto extends PartialType(CreateManualLessonDto, {
  skipNullProperties: false,
}) {}
