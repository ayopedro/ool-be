import {
  IsEmail,
  IsStrongPassword,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import {
  PASSWORD_COMPLEXITY_MESSAGE,
  PASSWORD_STRENGTH_OPTIONS,
} from './auth.constants';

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

  @ApiProperty({ description: PASSWORD_COMPLEXITY_MESSAGE })
  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  @IsStrongPassword(PASSWORD_STRENGTH_OPTIONS, {
    message: PASSWORD_COMPLEXITY_MESSAGE,
  })
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  currentPassword: string;

  @ApiProperty({ description: PASSWORD_COMPLEXITY_MESSAGE })
  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  @IsStrongPassword(PASSWORD_STRENGTH_OPTIONS, {
    message: PASSWORD_COMPLEXITY_MESSAGE,
  })
  newPassword: string;
}

export class GoogleLoginDto {
  @IsString()
  @MinLength(1)
  @MaxLength(8192)
  idToken: string;
}
