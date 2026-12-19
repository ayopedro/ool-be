import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { IsSenderAddress } from './sender-address';
import { MessageProvider } from './message-provider.enum';
import { DeliverySettingsDto } from './ses-settings.dto';

export class NewsletterEmailSettingsDto extends DeliverySettingsDto {
  @ApiProperty({ enum: MessageProvider })
  @IsEnum(MessageProvider)
  provider: MessageProvider;

  @ApiProperty({
    description:
      'Sender: an email address, or a name and address such as `Oasis of Life <info@example.org>`.',
  })
  @IsSenderAddress()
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
