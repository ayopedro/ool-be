import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** The most months a leader can plan in one go. */
export const MAX_ROTA_MONTHS = 6;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimEach = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;

export class RosterAssignmentDto {
  @ApiProperty({ example: '2026-12-06' })
  @Matches(DAY)
  date: string;

  @ApiProperty({ example: 'Sound' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  role: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  memberId: string;
}

export class SaveRosterDto {
  @ApiProperty({
    type: [String],
    example: ['Sound', 'Camera', 'Projection'],
    description: 'The roles people serve in.',
  })
  @Transform(trimEach)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(60, { each: true })
  roles: string[];

  @ApiProperty({
    type: [String],
    example: ['2026-12-06', '2026-12-13'],
    description:
      'The dates the team serves in the month, or across the months of a span.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(31 * MAX_ROTA_MONTHS)
  @Matches(DAY, { each: true })
  dates: string[];

  @ApiProperty({ type: [RosterAssignmentDto] })
  @IsArray()
  @ArrayMaxSize(620 * MAX_ROTA_MONTHS)
  @ValidateNested({ each: true })
  @Type(() => RosterAssignmentDto)
  assignments: RosterAssignmentDto[];

  @ApiPropertyOptional({ nullable: true, maxLength: 1000 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @ApiPropertyOptional({
    default: false,
    description: 'Tell everyone on the rota about their duties.',
  })
  @IsOptional()
  @IsBoolean()
  notify?: boolean;
}
