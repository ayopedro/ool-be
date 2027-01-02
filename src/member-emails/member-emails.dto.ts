import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class MemberEmailPreferencesDto {
  @ApiPropertyOptional({
    description:
      'Emails at all. Off sends none, keeping the choices below for when they are turned back on.',
  })
  @IsOptional()
  @IsBoolean()
  emailsOn?: boolean;

  @ApiPropertyOptional({ description: 'Get the weekly summary email.' })
  @IsOptional()
  @IsBoolean()
  weeklySummary?: boolean;

  @ApiPropertyOptional({ description: 'Get event reminders by email.' })
  @IsOptional()
  @IsBoolean()
  eventReminders?: boolean;
}

export class MemberEmailSettingsDto {
  @ApiPropertyOptional({ description: 'Send the weekly summary at all.' })
  @IsOptional()
  @IsBoolean()
  summaryEnabled?: boolean;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 6,
    description: 'Day the summary goes: 0 = Sunday … 6 = Saturday (UK).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  summaryDay?: number;

  @ApiPropertyOptional({
    example: '18:00',
    description: 'Time the summary goes, HH:mm (UK).',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
  summaryTime?: string;

  @ApiPropertyOptional({ description: 'Send event reminder emails at all.' })
  @IsOptional()
  @IsBoolean()
  remindersEnabled?: boolean;
}

export class EmailUnsubscribeDto {
  @IsString()
  @MaxLength(200)
  token: string;
}
