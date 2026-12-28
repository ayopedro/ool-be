import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { MAX_POST_IMAGES } from './post-images';

/** A post or reply on a group, department or fellowship wall: words, photos or both. */
export class WallPostBodyDto {
  @ApiPropertyOptional({
    description: 'The text. May be empty when the post has photos.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString()
  content?: string;

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_POST_IMAGES,
    description: 'Photo URLs returned by POST /uploads/post-images.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_POST_IMAGES)
  @IsString({ each: true })
  @MaxLength(2048, { each: true })
  images?: string[];
}
