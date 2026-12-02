import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

export class AccountLookupQueryDto {
  @ApiPropertyOptional({
    maxLength: 100,
    description:
      'Name or email to search for. Leave empty to list members alphabetically.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 21474836,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(21474836)
  page = 1;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 100,
    default: DEFAULT_PAGE_SIZE,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = DEFAULT_PAGE_SIZE;
}

export class PermissionProfileDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    uniqueItems: true,
    description: 'UUIDv4 scope IDs.',
  })
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  scopeIds: string[];
}

export class AssignRoleDto {
  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'string', enum: ['member', 'worker', 'admin'] },
    uniqueItems: true,
    description:
      'The full set of roles to hold. Required unless the legacy `role` is sent.',
  })
  @ValidateIf((dto: AssignRoleDto) => dto.role === undefined)
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(['member', 'worker', 'admin'], { each: true })
  roles?: ('member' | 'worker' | 'admin')[];

  @ApiPropertyOptional({
    enum: ['member', 'worker', 'admin'],
    description: 'Legacy single role; ignored when `roles` is sent.',
  })
  @ValidateIf((dto: AssignRoleDto) => dto.roles === undefined)
  @IsIn(['member', 'worker', 'admin'])
  role?: 'member' | 'worker' | 'admin';

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'A UUIDv4 profile ID is required when holding the admin role; otherwise it must be omitted.',
  })
  @ValidateIf((dto: AssignRoleDto) =>
    (dto.roles ?? (dto.role ? [dto.role] : [])).includes('admin'),
  )
  @IsUUID('4')
  permissionProfileId?: string;
}
