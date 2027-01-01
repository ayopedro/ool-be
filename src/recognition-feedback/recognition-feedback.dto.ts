import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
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

/** The most people one recognition can name. */
export const MAX_RECOGNISED = 20;

export class RecipientRefDto {
  @ApiProperty({ enum: RECIPIENT_TYPES })
  @IsIn(RECIPIENT_TYPES)
  type: RecipientType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

export class AddRecognitionRecipientsDto {
  @ApiProperty({
    type: [RecipientRefDto],
    maxItems: MAX_RECOGNISED,
    description: `People, groups, departments and fellowships to add. A recognition names up to ${MAX_RECOGNISED} in all.`,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RECOGNISED)
  @ValidateNested({ each: true })
  @Type(() => RecipientRefDto)
  recipients: RecipientRefDto[];
}

export class UpdateRecognitionDto {
  @ApiPropertyOptional({ maxLength: 5000, description: 'The new message.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(5000)
  content?: string;

  @ApiPropertyOptional({
    type: [RecipientRefDto],
    maxItems: MAX_RECOGNISED,
    description: `People, groups, departments and fellowships to add. Ones already named are skipped. A recognition names up to ${MAX_RECOGNISED} in all.`,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_RECOGNISED)
  @ValidateNested({ each: true })
  @Type(() => RecipientRefDto)
  recipients?: RecipientRefDto[];
}

export class SubmitRecognitionDto extends SubmitFeedbackDto {
  @ApiPropertyOptional({
    type: [RecipientRefDto],
    maxItems: MAX_RECOGNISED,
    description: `Who is recognised: up to ${MAX_RECOGNISED} people, groups, departments and fellowships, in the order they're named. Replaces recipientType and recipientId.`,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RECOGNISED)
  @ValidateNested({ each: true })
  @Type(() => RecipientRefDto)
  recipients?: RecipientRefDto[];

  @ApiPropertyOptional({
    enum: RECIPIENT_TYPES,
    description: 'One recipient, when recipients is left out.',
  })
  @ValidateIf((dto: SubmitRecognitionDto) => dto.recipients === undefined)
  @IsIn(RECIPIENT_TYPES)
  recipientType?: RecipientType;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'One recipient, when recipients is left out.',
  })
  @ValidateIf((dto: SubmitRecognitionDto) => dto.recipients === undefined)
  @IsUUID()
  recipientId?: string;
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
