import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsString, Matches, MaxLength } from 'class-validator';

export class SubmitTestimonyDto {
  @ApiProperty({
    description:
      'Testimony text containing at least one non-whitespace character.',
    maxLength: 5000,
  })
  @IsString()
  @Matches(/\S/)
  @MaxLength(5000)
  content: string;

  @ApiProperty({
    description: 'Whether the public response hides the author name.',
  })
  @IsBoolean()
  anonymous: boolean;
}
