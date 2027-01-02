import { WallPostBodyDto } from '../walls/wall-post.dto';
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

/** Words, photos or both: checked by postBody. */
export class CreateMemberPostDto extends WallPostBodyDto {}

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
