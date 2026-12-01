import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { TriviaDifficulty } from '../generated/prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const bool = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

export class AnswerTriviaDto {
  @ApiProperty({ format: 'uuid', description: 'Today’s question.' })
  @IsUUID()
  questionId: string;

  @ApiProperty({ minimum: 0, maximum: 3, description: 'The option chosen.' })
  @IsInt()
  @Min(0)
  @Max(3)
  choice: number;
}

export class TriviaHistoryQueryDto {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;
}

export class TriviaQuestionQueryDto extends TriviaHistoryQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: TriviaDifficulty })
  @IsOptional()
  @IsEnum(TriviaDifficulty)
  difficulty?: TriviaDifficulty;

  @ApiPropertyOptional({
    description: 'Only questions in use (true) or retired (false).',
  })
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  active?: boolean;
}

export class SaveTriviaQuestionDto {
  @ApiProperty({ maxLength: 300 })
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  question: string;

  @ApiProperty({ type: [String], minItems: 4, maxItems: 4 })
  @IsArray()
  @ArrayMinSize(4)
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(120, { each: true })
  options: string[];

  @ApiProperty({ minimum: 0, maximum: 3 })
  @IsInt()
  @Min(0)
  @Max(3)
  answerIndex: number;

  @ApiPropertyOptional({
    maxLength: 80,
    nullable: true,
    example: 'Genesis 6:14',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  reference?: string | null;

  @ApiProperty({ enum: TriviaDifficulty })
  @IsEnum(TriviaDifficulty)
  difficulty: TriviaDifficulty;

  @ApiPropertyOptional({
    default: true,
    description: 'False retires it: it won’t be asked again.',
  })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
