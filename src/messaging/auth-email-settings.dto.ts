import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  IsIn,
} from 'class-validator';
import { SmtpSettingsDto } from './smtp-settings.dto';

export class AuthEmailSettingsDto extends SmtpSettingsDto {
  @ApiPropertyOptional({ enum: ['resend', 'smtp'], default: 'resend' })
  @ValidateIf((dto: AuthEmailSettingsDto) => dto.provider !== undefined)
  @IsIn(['resend', 'smtp'])
  provider?: 'resend' | 'smtp';
  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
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
