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

export class PermissionProfileDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  scopeIds: string[];
}

export class AssignRoleDto {
  @IsIn(['member', 'admin'])
  role: 'member' | 'admin';

  @ValidateIf((dto: AssignRoleDto) => dto.role === 'admin')
  @IsUUID('4')
  permissionProfileId?: string;
}
