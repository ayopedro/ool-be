import {
  ArrayNotEmpty,
  ArrayMaxSize,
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

export enum AccountType {
  MEMBER = 'member',
  WORKER = 'worker',
  ADMIN = 'admin',
  OWNER = 'owner',
}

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

export class AccountTypeMembersQueryDto {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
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

  @ApiPropertyOptional({
    maxLength: 100,
    description:
      'Find people by first name, last name or email. Every word has to match.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  search?: string;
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
  @ArrayMaxSize(1)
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
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    uniqueItems: true,
    description:
      'Permission profiles assigned to an admin. Non-admin accounts cannot hold permission profiles.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  permissionProfileIds?: string[];

  @ApiPropertyOptional({
    format: 'uuid',
    deprecated: true,
    description: 'Legacy single-profile field; use permissionProfileIds.',
  })
  @IsOptional()
  @IsUUID('4')
  permissionProfileId?: string;
}
