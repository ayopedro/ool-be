import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { MessageProvider } from './message-provider.enum';
import { SmtpSettingsDto } from './smtp-settings.dto';

export class NewsletterEmailSettingsDto extends SmtpSettingsDto {
  @ApiProperty({ enum: MessageProvider })
  @IsEnum(MessageProvider)
  provider: MessageProvider;

  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  from: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description:
      'Required on first save or provider change; omit to preserve the saved key for the same provider.',
  })
  @ValidateIf((dto: NewsletterEmailSettingsDto) => dto.apiKey !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1024)
  apiKey?: string;
}
