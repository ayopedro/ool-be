import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trimOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

export class GivingCheckoutDto {
  @ApiProperty({ maxLength: 80, example: 'Tithe' })
  @Transform(trimOrNull)
  @IsString()
  @Matches(/\S/)
  @MaxLength(80)
  reason: string;

  @ApiProperty({
    description: 'Amount in pence (£1 to £10,000).',
    example: 2000,
  })
  @IsInt()
  @Min(100)
  @Max(1_000_000)
  amount: number;

  @ApiPropertyOptional({ maxLength: 120, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string | null;

  @ApiPropertyOptional({ maxLength: 320, nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string | null;

  @ApiPropertyOptional({
    enum: ['/give', '/portal/give'],
    description: 'Where to come back to after paying.',
  })
  @IsOptional()
  @IsIn(['/give', '/portal/give'])
  returnPath?: '/give' | '/portal/give';
}
