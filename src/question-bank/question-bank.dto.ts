import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { QuestionAudience, QuestionStatus } from '../generated/prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class AskQuestionDto {
  @ApiProperty({
    enum: QuestionAudience,
    description: 'Who the question is for.',
  })
  @IsEnum(QuestionAudience)
  audience: QuestionAudience;

  @ApiProperty({ maxLength: 3000 })
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(3000)
  question: string;

  @ApiPropertyOptional({
    maxLength: 120,
    description: 'Visitors only; optional.',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({
    format: 'email',
    description: 'Visitors only; optional, for a reply.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim()
      ? value.trim().toLowerCase()
      : undefined,
  )
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({
    description: 'Members: don’t show my name to those answering.',
  })
  @IsOptional()
  @IsBoolean()
  anonymous?: boolean;
}

export class PublishedQueryDto {
  @ApiPropertyOptional({ enum: QuestionAudience })
  @IsOptional()
  @IsEnum(QuestionAudience)
  audience?: QuestionAudience;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;
}

export class QuestionBankQueryDto extends PublishedQueryDto {
  @ApiPropertyOptional({ enum: QuestionStatus })
  @IsOptional()
  @IsEnum(QuestionStatus)
  status?: QuestionStatus;
}

export class AnswerQuestionDto {
  @ApiProperty({ maxLength: 5000 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  answer: string;

  @ApiPropertyOptional({
    default: true,
    description: 'Send the answer to whoever asked.',
  })
  @IsOptional()
  @IsBoolean()
  notify?: boolean;

  @ApiPropertyOptional({
    description: 'Also show it on the public questions page.',
  })
  @IsOptional()
  @IsBoolean()
  publish?: boolean;

  @ApiPropertyOptional({
    maxLength: 3000,
    description: 'Wording to publish, without anything personal.',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  publicQuestion?: string;
}

export class PublishQuestionDto {
  @ApiProperty()
  @IsBoolean()
  published: boolean;

  @ApiPropertyOptional({ maxLength: 3000, nullable: true })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  publicQuestion?: string | null;
}

export class QuestionStatusDto {
  @ApiProperty({ description: 'True to archive; false to bring it back.' })
  @IsBoolean()
  archived: boolean;
}
