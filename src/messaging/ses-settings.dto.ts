import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { SmtpSettingsDto } from './smtp-settings.dto';

export type SesSettingsFields = {
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
};

/** SMTP and Amazon SES fields; each provider rejects the other's. */
export class DeliverySettingsDto
  extends SmtpSettingsDto
  implements SesSettingsFields
{
  @ApiPropertyOptional({
    example: 'eu-west-2',
    description: 'Amazon SES region.',
  })
  @ValidateIf((dto: DeliverySettingsDto) => dto.region !== undefined)
  @IsString()
  @Matches(/^[a-z]{2}(-[a-z]+)+-\d$/, {
    message: 'Use an AWS region such as eu-west-2',
  })
  region?: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description: 'Amazon SES access key ID.',
  })
  @ValidateIf((dto: DeliverySettingsDto) => dto.accessKeyId !== undefined)
  @IsString()
  @Matches(/^[A-Z0-9]{16,128}$/, {
    message: 'That doesn’t look like an AWS access key ID',
  })
  accessKeyId?: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description: 'Amazon SES secret access key.',
  })
  @ValidateIf((dto: DeliverySettingsDto) => dto.secretAccessKey !== undefined)
  @IsString()
  @Matches(/^\S+$/)
  @MaxLength(256)
  secretAccessKey?: string;
}
