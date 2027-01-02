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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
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

const userSchema = {
  type: 'object' as const,
  required: [
    'id',
    'email',
    'role',
    'roles',
    'isSuperAdmin',
    'scopes',
    'profile',
    'termsAccepted',
  ],
  properties: {
    id: { type: 'string' as const },
    email: { type: 'string' as const },
    role: { type: 'string' as const },
    roles: { type: 'array' as const, items: { type: 'string' as const } },
    isSuperAdmin: { type: 'boolean' as const },
    scopes: { type: 'array' as const, items: { type: 'string' as const } },
    termsAccepted: { type: 'boolean' as const },
    profile: {
      type: 'object' as const,
      nullable: true,
      required: ['id', 'firstName', 'lastName'],
      properties: {
        id: { type: 'string' as const, format: 'uuid' },
        firstName: { type: 'string' as const },
        lastName: { type: 'string' as const },
        photoUrl: { type: 'string' as const, nullable: true },
        onboardedAt: {
          type: 'string' as const,
          format: 'date-time',
          nullable: true,
        },
        title: { type: 'string' as const, nullable: true },
        addressByTitle: {
          type: 'boolean' as const,
          description: 'Greet them by their title, such as "Deacon David".',
        },
      },
    },
  },
};
const tokenProperties = {
  accessToken: { type: 'string' as const },
  refreshToken: { type: 'string' as const },
};
const tokenSchema = {
  type: 'object' as const,
  required: ['accessToken', 'refreshToken'],
  properties: tokenProperties,
};
const sessionSchema = {
  ...tokenSchema,
  required: [...tokenSchema.required, 'user'],
  properties: { ...tokenProperties, user: userSchema },
};
const continuationTokenSchema = {
  type: 'object' as const,
  required: ['token'],
  properties: { token: { type: 'string' as const } },
};
const optionalContinuationSchema = {
  ...continuationTokenSchema,
  nullable: true,
};

@ApiTags('Authentication')
@ApiErrors(500)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly flows: AuthFlowService,
  ) {}

  @Post('signup')
  @ApiOperation({ summary: 'Request account signup' })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429)
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  signup(@Body() dto: SignupDto) {
    return this.flows.signup(dto);
  }

  @Post('signup/complete')
  @ApiOperation({ summary: 'Complete signup with a continuation token' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 429)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  completeSignup(@Body() dto: CompletePasswordDto) {
    return this.flows.completePassword(dto, AUTH_PURPOSE.VERIFY_EMAIL);
  }

  @Post('email-verification/request')
  @ApiOperation({ summary: 'Request an email verification code' })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429)
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  requestVerification(@Body() dto: EmailDto) {
    return this.flows.requestVerification(dto);
  }

  @Post('email-verification/confirm')
  @ApiOperation({ summary: 'Confirm an email verification code' })
  @ApiEnvelope(200, optionalContinuationSchema)
  @ApiErrors(400, 401, 429)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  confirmVerification(@Body() dto: VerifyCodeDto) {
    return this.flows.verifyCode(dto, AUTH_PURPOSE.VERIFY_EMAIL);
  }

  @Post('password/forgot')
  @ApiOperation({ summary: 'Request a password reset code' })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429)
  @HttpCode(202)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  forgotPassword(@Body() dto: EmailDto) {
    return this.flows.requestPasswordReset(dto);
  }

  @Post('password/verify')
  @ApiOperation({ summary: 'Verify a password reset code' })
  @ApiEnvelope(200, continuationTokenSchema)
  @ApiErrors(400, 401, 429)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  verifyPasswordCode(@Body() dto: VerifyCodeDto) {
    return this.flows.verifyCode(dto, AUTH_PURPOSE.PASSWORD_RESET);
  }

  @Post('password/reset')
  @ApiOperation({ summary: 'Reset a password with a continuation token' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401, 429)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  resetPassword(@Body() dto: CompletePasswordDto) {
    return this.flows.completePassword(dto, AUTH_PURPOSE.PASSWORD_RESET);
  }

  @Post('password/change')
  @ApiOperation({ summary: "Change the current user's password" })
  @ApiBearerAuth('access-token')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401)
  @HttpCode(200)
  changePassword(
    @Req() request: RequestWithUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.flows.changePassword(request.user.id, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'Get the current authenticated user' })
  @ApiBearerAuth('access-token')
  @ApiEnvelope(200, userSchema)
  @ApiErrors(401)
  me(@Req() request: RequestWithUser) {
    return presentUser(request.user);
  }

  @Post('terms')
  @ApiOperation({ summary: 'Agree to the current terms of use' })
  @ApiBearerAuth('access-token')
  @ApiEnvelope(200, {
    type: 'object' as const,
    required: ['termsAccepted'],
    properties: { termsAccepted: { type: 'boolean' as const } },
  })
  @ApiErrors(401)
  @HttpCode(200)
  acceptTerms(@Req() request: RequestWithUser) {
    return this.flows.acceptTerms(request.user.id);
  }

  @Post('google')
  @ApiOperation({ summary: 'Sign in with a Google ID token' })
  @ApiEnvelope(200, sessionSchema)
  @ApiErrors(400, 401, 429)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  google(@Body() dto: GoogleLoginDto) {
    return this.auth.googleLogin(dto.idToken);
  }

  @Post('login')
  @ApiOperation({ summary: 'Sign in with email and password' })
  @ApiEnvelope(200, sessionSchema)
  @ApiErrors(400, 401, 429)
  @HttpCode(200)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Rotate the current refresh token' })
  @ApiBearerAuth('refresh-token')
  @ApiEnvelope(200, tokenSchema)
  @ApiErrors(401)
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
  @ApiOperation({ summary: 'Revoke the current refresh session' })
  @ApiBearerAuth('refresh-token')
  @ApiEnvelope(200, nullData)
  @ApiErrors(401)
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
