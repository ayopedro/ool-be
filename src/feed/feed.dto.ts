import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FeedReactionType } from '../generated/prisma/enums';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { CursorQueryDto, IntQuery } from '../common/pagination';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class FeedQueryDto extends CursorQueryDto({ max: 50 }) {
  @ApiPropertyOptional({
    description: 'Only show posts I wrote (member posts and fellowship posts).',
    type: 'boolean',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  mine?: boolean;
}

export class CreateMemberPostDto {
  @ApiProperty({ minLength: 1 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  content: string;
}

export class SetReactionDto {
  @ApiProperty({ enum: FeedReactionType })
  @IsEnum(FeedReactionType)
  reaction: FeedReactionType;
}

export class CreateCommentDto {
  @ApiProperty({ minLength: 1, maxLength: 1000 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  body: string;
}

export class CommentQueryDto {
  @ApiPropertyOptional({
    description:
      'Load comments created before this comment id (for "load earlier").',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  before?: string;

  @IntQuery({
    max: 20,
    default: 20,
    description: 'How many comments to return (the feed previews a few).',
  })
  limit?: number;
}
