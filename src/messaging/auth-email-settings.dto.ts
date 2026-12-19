import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  IsIn,
} from 'class-validator';
import { IsSenderAddress } from './sender-address';
import { DeliverySettingsDto } from './ses-settings.dto';

export class AuthEmailSettingsDto extends DeliverySettingsDto {
  @ApiPropertyOptional({ enum: ['resend', 'smtp', 'ses'], default: 'resend' })
  @ValidateIf((dto: AuthEmailSettingsDto) => dto.provider !== undefined)
  @IsIn(['resend', 'smtp', 'ses'])
  provider?: 'resend' | 'smtp' | 'ses';
  @ApiProperty({
    description:
      'Sender: an email address, or a name and address such as `Oasis of Life <info@example.org>`.',
  })
  @IsSenderAddress()
  from: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description:
      'Required on first save or when switching to Resend; omit to preserve the saved Resend key.',
  })
  @ValidateIf((dto: AuthEmailSettingsDto) => dto.apiKey !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1024)
  apiKey?: string;
}
