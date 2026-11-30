import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateEventDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  times: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/,
  )
  startsAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  startTimezone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'HTTP or HTTPS URL.' })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(2048)
  imageUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageAlt?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'HTTP or HTTPS URL.' })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(2048)
  calendarUrl?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'HTTP or HTTPS URL.' })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(2048)
  registrationUrl?: string | null;

  @ApiPropertyOptional({
    default: true,
    description: 'Send a reminder the day before. Needs a start time.',
  })
  @IsOptional()
  @IsBoolean()
  sendReminder?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'A Christian social responsibility (outreach) event.',
  })
  @IsOptional()
  @IsBoolean()
  isCsr?: boolean;

  @ApiPropertyOptional({
    default: false,
    description:
      'For department events: also list it on the church website.',
  })
  @IsOptional()
  @IsBoolean()
  showOnWebsite?: boolean;
}

export class CreateEventRequestDto extends CreateEventDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsBoolean()
  createAnnouncement?: boolean;
}

export class UpdateEventDto extends PartialType(CreateEventDto, {
  skipNullProperties: false,
}) {}

export class CreateAnnouncementDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  title: string;

  @IsString()
  @MaxLength(5000)
  body: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Local wall time in 24-hour HH:mm format, without a timezone.',
    example: '09:30',
  })
  @IsOptional()
  @IsString()
  @MaxLength(5)
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
  time?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'HTTP or HTTPS URL.' })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(2048)
  imageUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageAlt?: string | null;
}

export class UpdateAnnouncementDto extends PartialType(CreateAnnouncementDto, {
  skipNullProperties: false,
}) {}
