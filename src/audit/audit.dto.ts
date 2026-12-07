import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { OffsetQueryDto } from '../common/pagination';

/** The audit log, newest first. The service checks the formats and answers 400 for anything else. */
export class AuditQueryDto extends OffsetQueryDto() {
  @ApiPropertyOptional({
    pattern: '^[a-z_]{1,64}$',
    description: 'Only this action, e.g. event_create.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  action?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only what this person did, including the pages they opened.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  userId?: string;
}
