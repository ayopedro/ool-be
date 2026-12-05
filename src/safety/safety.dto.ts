import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { ReportReason, ReportTargetKind } from '../generated/prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class CreateReportDto {
  @ApiProperty({
    enum: ReportTargetKind,
    description: 'What is being reported.',
  })
  @IsEnum(ReportTargetKind)
  kind: ReportTargetKind;

  @ApiProperty({ description: "The post's, comment's or member's id." })
  @IsUUID()
  id: string;

  @ApiProperty({ enum: ReportReason })
  @IsEnum(ReportReason)
  reason: ReportReason;

  @ApiPropertyOptional({ maxLength: 1000 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class ReportQueryDto {
  @ApiPropertyOptional({ enum: ['OPEN', 'RESOLVED'], default: 'OPEN' })
  @IsOptional()
  @IsIn(['OPEN', 'RESOLVED'])
  status?: 'OPEN' | 'RESOLVED';

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

export class ResolveReportDto {
  @ApiPropertyOptional({
    description: 'Delete the reported post or comment (and its replies).',
  })
  @IsOptional()
  @IsBoolean()
  removeContent?: boolean;

  @ApiPropertyOptional({
    description:
      'Suspend the person reported or who wrote it. Needs member:suspend.',
  })
  @IsOptional()
  @IsBoolean()
  suspend?: boolean;

  @ApiPropertyOptional({ maxLength: 1000 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
