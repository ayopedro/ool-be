import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class AuthEmailSettingsDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  from: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description:
      'Required on first save or when replacing SMTP settings; omit to preserve the saved Resend key.',
  })
  @ValidateIf((dto: AuthEmailSettingsDto) => dto.apiKey !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1024)
  apiKey?: string;
}
