import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class EmailDto {
  @IsEmail()
  @MaxLength(320)
  email: string;
}

export class SignupDto extends EmailDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName: string;
}

export class VerifyCodeDto extends EmailDto {
  @IsString()
  @Matches(/^\d{6}$/)
  code: string;
}

export class CompletePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  token: string;

  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  currentPassword: string;

  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  newPassword: string;
}

export class GoogleLoginDto {
  @IsString()
  @MinLength(1)
  @MaxLength(8192)
  idToken: string;
}
