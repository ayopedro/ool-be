import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class QuizQuestionDto {
  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  prompt: string;

  @ApiProperty({ type: [String], minItems: 2, maxItems: 6 })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  options: string[];

  @ApiProperty({ minimum: 0, description: 'Index of the correct option.' })
  @IsInt()
  @Min(0)
  correctIndex: number;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  explanation?: string | null;
}

export class SaveQuizDto {
  @ApiProperty({
    type: [QuizQuestionDto],
    maxItems: 30,
    description:
      'Replaces every question for the lesson. Send an empty list to remove the quiz.',
  })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => QuizQuestionDto)
  questions: QuizQuestionDto[];
}

export class QuizAttemptDto {
  @ApiProperty({
    type: [Number],
    description: 'The chosen option index for each question, in order.',
  })
  @IsArray()
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  answers: number[];
}
