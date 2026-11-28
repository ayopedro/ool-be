import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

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
  @IsIn(['member', 'admin'])
  role: 'member' | 'admin';

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'A UUIDv4 profile ID is required for admin roles; member roles cannot have a profile ID.',
  })
  @ValidateIf((dto: AssignRoleDto) => dto.role === 'admin')
  @IsUUID('4')
  permissionProfileId?: string;
}
