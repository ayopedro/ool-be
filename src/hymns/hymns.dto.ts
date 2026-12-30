import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class HymnQueryDto {
  @ApiPropertyOptional({
    maxLength: 100,
    description: 'A hymn number, or words from its title or verses.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}
