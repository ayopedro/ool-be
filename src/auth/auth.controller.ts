import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthStrategy } from '../common/decorators/auth-strategy.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { AuthService } from './auth.service';
import { AuthFlowService } from './auth-flow.service';
import {
  presentUser,
  type RefreshRequest,
  type RequestWithUser,
} from './authenticated-request';
import { LoginDto } from './login.dto';
import {
  ChangePasswordDto,
  CompletePasswordDto,
  EmailDto,
  GoogleLoginDto,
  SignupDto,
  VerifyCodeDto,
} from './auth.dto';
import { AUTH_PURPOSE, AUTH_TOKEN_TYPE } from './auth.constants';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly flows: AuthFlowService,
  ) {}

  @Post('signup')
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  signup(@Body() dto: SignupDto) {
    return this.flows.signup(dto);
  }

  @Post('signup/complete')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  completeSignup(@Body() dto: CompletePasswordDto) {
    return this.flows.completePassword(dto, AUTH_PURPOSE.VERIFY_EMAIL);
  }

  @Post('email-verification/request')
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  requestVerification(@Body() dto: EmailDto) {
    return this.flows.requestVerification(dto);
  }

  @Post('email-verification/confirm')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  confirmVerification(@Body() dto: VerifyCodeDto) {
    return this.flows.verifyCode(dto, AUTH_PURPOSE.VERIFY_EMAIL);
  }

  @Post('password/forgot')
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  forgotPassword(@Body() dto: EmailDto) {
    return this.flows.requestPasswordReset(dto);
  }

  @Post('password/verify')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  verifyPasswordCode(@Body() dto: VerifyCodeDto) {
    return this.flows.verifyCode(dto, AUTH_PURPOSE.PASSWORD_RESET);
  }

  @Post('password/reset')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  resetPassword(@Body() dto: CompletePasswordDto) {
    return this.flows.completePassword(dto, AUTH_PURPOSE.PASSWORD_RESET);
  }

  @Post('password/change')
  @HttpCode(200)
  changePassword(
    @Req() request: RequestWithUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.flows.changePassword(request.user.id, dto);
  }

  @Get('me')
  me(@Req() request: RequestWithUser) {
    return presentUser(request.user);
  }

  @Post('google')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  google(@Body() dto: GoogleLoginDto) {
    return this.auth.googleLogin(dto.idToken);
  }

  @Post('login')
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Post('refresh')
  @HttpCode(200)
  @AuthStrategy(AUTH_TOKEN_TYPE.REFRESH)
  refresh(@Req() request: RefreshRequest) {
    return this.auth.refresh(
      request.user.id,
      request.refreshSession.id,
      request.refreshSession.tokenHash,
      request.user.tokenVersion,
    );
  }

  @Post('logout')
  @HttpCode(200)
  @AuthStrategy(AUTH_TOKEN_TYPE.REFRESH)
  async logout(@Req() request: RefreshRequest) {
    await this.auth.logout(
      request.user.id,
      request.refreshSession.id,
      request.refreshSession.tokenHash,
    );
  }
}
