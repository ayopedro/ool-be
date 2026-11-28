import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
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
      'Required for named submissions; omit for anonymous submissions.',
  })
  @Transform(trim)
  @ValidateIf((dto: SubmitFeedbackDto) => !dto.anonymous)
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  authorName?: string;
}

export class SubmitRecognitionDto extends SubmitFeedbackDto {
  @ApiProperty({ enum: ['MEMBER', 'GROUP'] })
  @IsIn(['MEMBER', 'GROUP'])
  recipientType: 'MEMBER' | 'GROUP';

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
}
