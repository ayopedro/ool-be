import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsUUID, Matches } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CalendarQueryDto {
  @ApiProperty({
    example: '2026-12-01',
    description: 'First day (YYYY-MM-DD).',
  })
  @IsDateString({ strict: true })
  @Matches(DAY)
  from: string;

  @ApiProperty({
    example: '2026-12-31',
    description: 'Last day (YYYY-MM-DD), up to 100 days after `from`.',
  })
  @IsDateString({ strict: true })
  @Matches(DAY)
  to: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Just this department’s calendar.',
  })
  @IsOptional()
  @IsUUID()
  department?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Just this group’s calendar.',
  })
  @IsOptional()
  @IsUUID()
  group?: string;
}
