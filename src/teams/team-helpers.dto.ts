import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsEnum } from 'class-validator';
import { TeamPermission } from '../generated/prisma/enums';

export class SetTeamPermissionsDto {
  @ApiProperty({
    enum: TeamPermission,
    isArray: true,
    description:
      'Everything this member is handed; an empty list takes it all back. House fellowships have no EVENTS.',
  })
  @IsArray()
  @ArrayMaxSize(4)
  @IsEnum(TeamPermission, { each: true })
  permissions: TeamPermission[];
}
