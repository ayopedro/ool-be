import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class SmtpSettingsDto {
  @ApiPropertyOptional()
  @ValidateIf((dto: SmtpSettingsDto) => dto.host !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9.:-]+$/)
  @MaxLength(253)
  host?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 65535 })
  @ValidateIf((dto: SmtpSettingsDto) => dto.port !== undefined)
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @ApiPropertyOptional()
  @ValidateIf((dto: SmtpSettingsDto) => dto.secure !== undefined)
  @IsBoolean()
  secure?: boolean;

  @ApiPropertyOptional({ writeOnly: true })
  @ValidateIf((dto: SmtpSettingsDto) => dto.username !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1024)
  username?: string;

  @ApiPropertyOptional({ writeOnly: true })
  @ValidateIf((dto: SmtpSettingsDto) => dto.password !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1024)
  password?: string;
}
