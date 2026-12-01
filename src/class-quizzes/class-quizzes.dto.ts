import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { QuizQuestionDto } from '../quizzes/quiz.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SaveClassQuizDto {
  @ApiProperty({
    maxLength: 120,
    example: 'Sunday school quiz: the life of Joseph',
  })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  title: string;

  @ApiPropertyOptional({ maxLength: 1000, nullable: true })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 180,
    nullable: true,
    description: 'Minutes each person has from pressing Start.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(180)
  timeLimitMinutes?: number | null;

  @ApiPropertyOptional({
    format: 'date-time',
    nullable: true,
    description: 'Closes by itself at this time.',
  })
  @IsOptional()
  @IsDateString()
  closesAt?: string | null;

  @ApiPropertyOptional({
    default: true,
    description: 'Give each person their own order.',
  })
  @IsOptional()
  @IsBoolean()
  shuffle?: boolean;

  @ApiProperty({ type: [QuizQuestionDto], maxItems: 100 })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuizQuestionDto)
  questions: QuizQuestionDto[];
}

export class StartClassQuizDto {
  @ApiPropertyOptional({ maxLength: 120, description: 'Guests only.' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ format: 'email', description: 'Guests only.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;
}

export class ClassQuizAnswerDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  questionId: string;

  @ApiProperty({
    minimum: 0,
    maximum: 5,
    description: 'Position of the option as shown.',
  })
  @IsInt()
  @Min(0)
  @Max(5)
  choice: number;
}

export class SubmitClassQuizDto {
  @ApiProperty({ description: 'The token returned when the quiz was started.' })
  @IsString()
  @MinLength(20)
  @MaxLength(100)
  token: string;

  @ApiProperty({ type: [ClassQuizAnswerDto], maxItems: 100 })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ClassQuizAnswerDto)
  answers: ClassQuizAnswerDto[];
}

export class ClassQuizTokenQueryDto {
  @ApiPropertyOptional({
    description: 'A guest’s token, to see their own entry.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  token?: string;
}
