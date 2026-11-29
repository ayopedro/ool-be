import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { ListCounsellingRequestsDto } from '../counselling/counselling.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SubmitFeedbackDto {
  @ApiProperty({ maxLength: 5000 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(5000)
  content: string;

  @ApiProperty()
  @IsBoolean()
  anonymous: boolean;

  @ApiPropertyOptional({
    maxLength: 120,
    description:
      'Needed for named submissions from people who are not signed in. Signed-in members are named from their profile.',
  })
  @Transform(trim)
  @ValidateIf(
    (dto: SubmitFeedbackDto) => !dto.anonymous && dto.authorName !== undefined,
  )
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  authorName?: string;
}

export const RECIPIENT_TYPES = [
  'MEMBER',
  'GROUP',
  'DEPARTMENT',
  'FELLOWSHIP',
] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];

export class SubmitRecognitionDto extends SubmitFeedbackDto {
  @ApiProperty({ enum: RECIPIENT_TYPES })
  @IsIn(RECIPIENT_TYPES)
  recipientType: RecipientType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  recipientId: string;
}

export class ListRecognitionFeedbackDto extends ListCounsellingRequestsDto {}

export class RecipientQueryDto extends ListCounsellingRequestsDto {
  @ApiProperty({ minLength: 2, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Matches(/^[^%_\\]+$/)
  q: string;

  @ApiPropertyOptional({ enum: RECIPIENT_TYPES, default: 'MEMBER' })
  @IsOptional()
  @IsIn(RECIPIENT_TYPES)
  type: RecipientType = 'MEMBER';
}
