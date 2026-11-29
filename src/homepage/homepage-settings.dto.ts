import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class HomepageSettingsDto {
  @ApiProperty({
    type: 'string',
    nullable: true,
    maxLength: 2048,
    description:
      'Absolute HTTP or HTTPS URL of the hero photo, usually from POST /uploads/images. Null uses the default photo.',
  })
  @ValidateIf((dto: HomepageSettingsDto) => dto.heroImageUrl !== null)
  @IsString()
  @MaxLength(2048)
  @IsUrl({
    require_protocol: true,
    require_tld: false,
    protocols: ['http', 'https'],
  })
  heroImageUrl: string | null;

  @ApiProperty({
    type: 'string',
    nullable: true,
    maxLength: 200,
    description:
      'Describes the photo for screen readers. Required when a photo is set.',
  })
  @Transform(trim)
  @ValidateIf((dto: HomepageSettingsDto) => dto.heroImageUrl !== null)
  @IsString()
  @Matches(/\S/, { message: 'Describe the photo for screen readers' })
  @MaxLength(200)
  heroImageAlt: string | null;
}
