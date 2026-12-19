import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateGroupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  tagline: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  description: string;

  @ApiPropertyOptional({
    description: "The leader's name as shown on the group. Empty for none yet.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  leader?: string;

  @ApiPropertyOptional({
    description: 'One activity per line. Empty for none yet.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  activities?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  image?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  audience?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  hue?: string;

  @IsIn(['open', 'closed', 'information-only'])
  access: string;

  @ApiPropertyOptional({
    description: 'Hide the group from non-members and disable join requests.',
  })
  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;

  @ApiPropertyOptional({
    description: 'Whether the group can have rotas. Needs groups:write.',
  })
  @IsOptional()
  @IsBoolean()
  allowRota?: boolean;

  @ApiPropertyOptional({
    enum: ['MALE', 'FEMALE'],
    nullable: true,
    description:
      'Men only or women only. Members join or ask to join only when their profile gender matches; leaders and admins can still add anyone. Null for everyone.',
  })
  @IsOptional()
  @IsIn(['MALE', 'FEMALE'])
  gender?: 'MALE' | 'FEMALE' | null;
}

export class UpdateGroupDto extends PartialType(CreateGroupDto, {
  skipNullProperties: false,
}) {
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'One of the group’s members, to lead it: they can moderate its wall, approve join requests and manage its events. Members only.',
  })
  @IsOptional()
  @IsUUID()
  leaderMemberId?: string | null;
}
