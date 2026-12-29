import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { DevotionalAudience } from '../generated/prisma/enums';

export class DevotionalQueryDto {
  @ApiPropertyOptional({ enum: DevotionalAudience, default: 'ADULT' })
  @IsOptional()
  @IsEnum(DevotionalAudience)
  audience: DevotionalAudience = DevotionalAudience.ADULT;
}

/** Changes name their audience, so a slip can't replace or remove the wrong one. */
export class DevotionalAudienceDto {
  @ApiProperty({ enum: DevotionalAudience })
  @IsEnum(DevotionalAudience)
  audience: DevotionalAudience;
}
