import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { StrongPassword } from './password-policy';

export class EmailDto {
  @IsEmail()
  @MaxLength(320)
  email: string;
}

export class SignupDto extends EmailDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  firstName: string;

  @IsString()
  @MinLength(1)
  @MaxLength(30)
  lastName: string;

  /** True when they ticked "I agree to the terms of use" on the form. */
  @IsOptional()
  @IsBoolean()
  acceptTerms?: boolean;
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

  @StrongPassword()
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  currentPassword: string;

  @StrongPassword()
  newPassword: string;
}

export class GoogleLoginDto {
  @IsString()
  @MinLength(1)
  @MaxLength(8192)
  idToken: string;
}
