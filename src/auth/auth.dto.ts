import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import {
  PASSWORD_COMPLEXITY_MESSAGE,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PATTERN,
} from './auth.constants';
import { IsNotCommonPassword } from './password-policy';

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

  @ApiProperty({
    description: PASSWORD_COMPLEXITY_MESSAGE,
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: 1024,
  })
  @IsString()
  @MaxLength(1024)
  @Matches(PASSWORD_PATTERN, { message: PASSWORD_COMPLEXITY_MESSAGE })
  @IsNotCommonPassword()
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  currentPassword: string;

  @ApiProperty({
    description: PASSWORD_COMPLEXITY_MESSAGE,
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: 1024,
  })
  @IsString()
  @MaxLength(1024)
  @Matches(PASSWORD_PATTERN, { message: PASSWORD_COMPLEXITY_MESSAGE })
  @IsNotCommonPassword()
  newPassword: string;
}

export class GoogleLoginDto {
  @IsString()
  @MinLength(1)
  @MaxLength(8192)
  idToken: string;
}
