import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsString,
  IsUrl,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class LivestreamSettingsDto {
  @ApiProperty({
    description: 'Absolute HTTP or HTTPS URL, or empty when disabled.',
    maxLength: 2048,
  })
  @ValidateIf(
    (dto: LivestreamSettingsDto) => dto.url !== '' || dto.enabled !== false,
  )
  @IsString()
  @MaxLength(2048)
  @IsUrl({
    require_protocol: true,
    require_tld: false,
    protocols: ['http', 'https'],
  })
  url: string;

  @ApiProperty()
  @IsBoolean()
  enabled: boolean;
}
