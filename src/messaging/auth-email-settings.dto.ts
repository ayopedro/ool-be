import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class AuthEmailSettingsDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  from: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/)
  @MaxLength(253)
  host: string;

  @ApiProperty({ minimum: 1, maximum: 65535 })
  @IsInt()
  @Min(1)
  @Max(65535)
  port: number;

  @ApiProperty({
    description: 'True for implicit TLS; false requires STARTTLS.',
  })
  @IsBoolean()
  secure: boolean;

  @ApiProperty()
  @IsString()
  @Matches(/\S/)
  @MaxLength(512)
  username: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description: 'Required on first save; omit to preserve the saved password.',
  })
  @ValidateIf((dto: AuthEmailSettingsDto) => dto.password !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1024)
  password?: string;
}
