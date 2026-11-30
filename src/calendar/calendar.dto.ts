import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, Matches } from 'class-validator';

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
}
