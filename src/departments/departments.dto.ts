import { Transform } from 'class-transformer';
import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBooleanString,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class CreateDepartmentDto {
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(100)
  slug: string;

  @ApiProperty({ minLength: 1 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({ minLength: 1 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  tagline: string;

  @ApiProperty({ minLength: 1 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'Not accepted: a new department has no members, and only members can lead. Choose the leader from its members afterwards.',
  })
  @IsOptional()
  @IsUUID()
  leaderUserId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'Not accepted when creating: only members can lead, so choose the leader once members have been added.',
  })
  @IsOptional()
  @IsUUID()
  leaderMemberId?: string | null;

  @ApiProperty({
    type: 'array',
    maxItems: 100,
    items: { type: 'string', maxLength: 500 },
  })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  activities: string[];

  @ApiPropertyOptional({ nullable: true, description: 'HTTP or HTTPS URL.' })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(2048)
  image?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  hue?: string | null;

  @ApiPropertyOptional({ default: false })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  isPublic?: boolean;
}

export class UpdateDepartmentDto extends PartialType(
  OmitType(CreateDepartmentDto, ['leaderUserId', 'leaderMemberId'] as const),
  { skipNullProperties: false },
) {
  @ApiPropertyOptional({
    maxLength: 200,
    description:
      'The leader’s name as shown. Empty when the department has no leader yet.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(200)
  leaderName?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'One of the department’s members, to lead it with the leader’s permissions. Members only. Null for no leader.',
  })
  @IsOptional()
  @IsUUID()
  leaderMemberId?: string | null;
}

export class DepartmentListQuery {
  @ApiPropertyOptional({
    enum: ['true', 'false', '1', '0'],
    description:
      'Only "true" selects archived departments; "1" selects active departments.',
  })
  @IsOptional()
  @IsBooleanString()
  archived?: string;
}
