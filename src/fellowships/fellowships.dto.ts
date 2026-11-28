import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { FellowshipMeetingMode } from '../generated/prisma/client';

export class FellowshipDirectoryQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  area?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class CreateFellowshipDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/)
  name: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  @Matches(/\S/)
  description: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Matches(/\S/)
  area: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  meetingDayOfWeek: number;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  meetingStartTime: string;

  @IsString()
  @IsTimeZone()
  timezone: string;

  @IsEnum(FellowshipMeetingMode)
  meetingMode: FellowshipMeetingMode;

  @ApiPropertyOptional({
    description:
      'Required for ONLINE and HYBRID meetings; optional for IN_PERSON meetings.',
  })
  @ValidateIf(
    (dto: CreateFellowshipDto, value: unknown) =>
      dto.meetingMode !== 'IN_PERSON' ||
      (value !== undefined && value !== null),
  )
  @IsUrl({ require_protocol: true })
  @MaxLength(2048)
  onlineMeetingUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  venueName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  address?: string;
}

export class CreateFellowshipPostDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  @Matches(/\S/)
  content: string;
}
