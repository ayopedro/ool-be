import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class SubscribeDto {
  @IsEmail()
  @MaxLength(320)
  email: string;
}

export class NewsletterTokenDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  token: string;
}

export class SendNewsletterDto {
  @IsString()
  @Matches(/^(?!drafts\.)[A-Za-z0-9._-]+$/)
  @MaxLength(128)
  documentId: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(128)
  revision: string;
}
