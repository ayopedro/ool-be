import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { FellowshipMeetingMode } from '../generated/prisma/client';
import { CursorQueryDto } from '../common/pagination';
import { WallPostBodyDto } from '../walls/wall-post.dto';

export class FellowshipDirectoryQueryDto extends CursorQueryDto({ max: 50 }) {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  area?: string;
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

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 6 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  meetingDayOfWeek: number;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  meetingStartTime: string;

  @ApiProperty({ description: 'IANA time zone name.' })
  @IsString()
  @IsTimeZone()
  timezone: string;

  @IsEnum(FellowshipMeetingMode)
  meetingMode: FellowshipMeetingMode;

  @ApiPropertyOptional({
    description:
      'Required and non-null for ONLINE and HYBRID meetings; optional or null for IN_PERSON meetings.',
    nullable: true,
  })
  @ValidateIf(
    (dto: CreateFellowshipDto, value: unknown) =>
      dto.meetingMode !== 'IN_PERSON' ||
      (value !== undefined && value !== null),
  )
  @IsUrl({ require_protocol: true })
  @MaxLength(2048)
  onlineMeetingUrl?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  venueName?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  address?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'The member who leads the fellowship, if assigned.',
  })
  @IsOptional()
  @IsUUID()
  leaderMemberId?: string | null;
}

export class CreateFellowshipPostDto extends WallPostBodyDto {}

export class SetFellowshipLeaderDto {
  @ApiProperty({
    type: 'string',
    format: 'uuid',
    nullable: true,
    description:
      'A member of the fellowship to lead it, or null for no leader.',
  })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  memberId!: string | null;
}
