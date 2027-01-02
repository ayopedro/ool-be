import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { randomBytes, randomUUID } from 'node:crypto';
import { AppUtilities } from '../common/app.utilities';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { MessageQueueService } from '../messaging/message-queue.service';
import {
  AUTH_PURPOSE,
  PASSWORD_HASH_OPTIONS,
  type AuthPurpose,
} from './auth.constants';
import { AuthTokenStore, CODES_PER_HOUR } from './auth-token.store';
import { AuditService } from '../audit/audit.service';
import { isDisposableEmail } from './disposable-email';
import type {
  ChangePasswordDto,
  CompletePasswordDto,
  EmailDto,
  SignupDto,
  VerifyCodeDto,
} from './auth.dto';
import { termsAccepted } from './terms';

/**
 * They're having another go at signing up: start the reminders again, a couple of days
 * from now (see SignupRemindersService).
 */
const SIGNUP_RETRIED = () => ({
  signupReminders: 0,
  signupRemindedAt: new Date(),
});

/**
 * Why no code was sent, for the logs. The person is told the same thing either way, so the
 * form doesn't reveal which addresses have accounts.
 */
function noCodeReason(
  user: {
    isActive: boolean;
    emailVerified: boolean;
    passwordHash: string | null;
    googleSubject: string | null;
  } | null,
) {
  if (!user) return 'no account with that address';
  if (user.googleSubject) return 'the account signs in with Google';
  if (user.passwordHash || user.isActive)
    return 'the account is already set up';
  if (user.emailVerified) return 'the address is already verified';
  return 'the account is not waiting for a code';
}

@Injectable()
export class AuthFlowService {
  private readonly logger = new Logger(AuthFlowService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessageQueueService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly tokens: AuthTokenStore,
    private readonly audit: AuditService,
  ) {}

  async signup(dto: SignupDto): Promise<void> {
    const email = dto.email.trim().toLowerCase();
    if (
      this.config.get('app.environment', { infer: true }) === 'production' &&
      isDisposableEmail(email)
    ) {
      throw new BadRequestException(
        'Disposable email addresses are not allowed',
      );
    }
    const firstName = dto.firstName.trim();
    const lastName = dto.lastName.trim();
    if (!firstName || !lastName)
      throw new BadRequestException('Name is required');

    let user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        isActive: true,
        emailVerified: true,
        passwordHash: true,
        googleSubject: true,
        tokenVersion: true,
      },
    });
    let created = false;
    if (!user) {
      try {
        user = await this.prisma.user.create({
          data: {
            email,
            isActive: false,
            ...(dto.acceptTerms ? termsAccepted() : {}),
            roles: { connect: { name: 'member' } },
            member: { create: { firstName, lastName } },
          },
          select: {
            id: true,
            isActive: true,
            emailVerified: true,
            passwordHash: true,
            googleSubject: true,
            tokenVersion: true,
          },
        });
        created = true;
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        ) {
          throw error;
        }
        user = await this.prisma.user.findUnique({
          where: { email },
          select: {
            id: true,
            isActive: true,
            emailVerified: true,
            passwordHash: true,
            googleSubject: true,
            tokenVersion: true,
          },
        });
      }
    }

    if (created && user)
      await this.audit.record('signup', user.id, { privateGroup: false });
    const eligible =
      user && !user.isActive && !user.passwordHash && !user.googleSubject;
    // Signing up again before finishing: keep their latest agreement, and give them time
    // before the next "finish signing up" reminder.
    if (eligible && user && !created)
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          ...(dto.acceptTerms ? termsAccepted() : {}),
          ...SIGNUP_RETRIED(),
        },
      });
    if (!eligible)
      this.logger.log(
        `Sign-up sent no verification code${user ? ` (user ${user.id})` : ''}: ${noCodeReason(user)}`,
      );
    await this.queueChallenge(
      eligible && user ? user : undefined,
      AUTH_PURPOSE.VERIFY_EMAIL,
    );
  }

  /** Record that a signed-in person agreed to the current terms of use. */
  async acceptTerms(userId: string): Promise<{ termsAccepted: true }> {
    await this.prisma.user.update({
      where: { id: userId },
      data: termsAccepted(),
    });
    return { termsAccepted: true };
  }

  async requestVerification(dto: EmailDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
      select: {
        id: true,
        emailVerified: true,
        isActive: true,
        passwordHash: true,
        googleSubject: true,
        tokenVersion: true,
      },
    });
    const unfinished =
      user && !user.isActive && !user.passwordHash && !user.googleSubject;
    if (user && unfinished)
      await this.prisma.user.update({
        where: { id: user.id },
        data: SIGNUP_RETRIED(),
      });
    const eligible = user && (!user.emailVerified || unfinished);
    if (!eligible)
      this.logger.log(
        `Verification code request sent no code${user ? ` (user ${user.id})` : ''}: ${noCodeReason(user)}`,
      );
    await this.queueChallenge(
      eligible ? user : undefined,
      AUTH_PURPOSE.VERIFY_EMAIL,
    );
  }

  async requestPasswordReset(dto: EmailDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
      select: {
        id: true,
        isActive: true,
        emailVerified: true,
        passwordHash: true,
        tokenVersion: true,
      },
    });
    const eligible =
      user?.isActive && user.emailVerified && user.passwordHash
        ? user
        : undefined;
    await this.queueChallenge(eligible, AUTH_PURPOSE.PASSWORD_RESET);
    if (eligible)
      void this.audit.record('password_reset_request', eligible.id, {
        privateGroup: false,
      });
  }

  /**
   * An admin sends a member the same reset code they'd get from "Forgot password". The admin
   * never sets or sees the password. Unlike the public route, this says why nothing was sent.
   */
  async sendPasswordResetFor(memberId: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { member: { id: memberId } },
      select: {
        id: true,
        isActive: true,
        isSuspended: true,
        emailVerified: true,
        passwordHash: true,
        googleSubject: true,
        tokenVersion: true,
      },
    });
    if (!user || !user.isActive)
      throw new NotFoundException('Member not found');
    if (user.isSuspended)
      throw new ConflictException(
        'Reinstate this member before resetting their password',
      );
    if (!user.emailVerified)
      throw new ConflictException(
        "This member hasn't verified their email yet, so a reset code can't reach them",
      );
    if (!user.passwordHash)
      throw new ConflictException(
        user.googleSubject
          ? 'This member signs in with Google, so there is no password to reset'
          : 'This member has no password yet',
      );
    const result = await this.queueChallenge(user, AUTH_PURPOSE.PASSWORD_RESET);
    if (result === 'recent')
      throw new ConflictException(
        'A code was sent less than a minute ago. Try again shortly',
      );
    if (result === 'hourly-limit')
      throw new ConflictException(
        `${CODES_PER_HOUR} codes were sent in the last hour. Try again later`,
      );
  }

  async verifyCode(dto: VerifyCodeDto, purpose: AuthPurpose) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
      select: {
        id: true,
        isActive: true,
        passwordHash: true,
        googleSubject: true,
        tokenVersion: true,
      },
    });
    const id = user
      ? await this.tokens.currentChallengeId(user.id, purpose)
      : null;
    if (!user || !id)
      throw new UnauthorizedException('Invalid or expired code');

    const expectedHash = AppUtilities.hashVerificationCode(
      id,
      dto.code,
      this.config.get('auth.codeSecret', { infer: true }),
    );
    const continuation = randomBytes(32).toString('base64url');
    const claimed = await this.tokens.claimCode(
      user.id,
      purpose,
      id,
      expectedHash,
      user.tokenVersion,
      AppUtilities.hashOpaqueToken(continuation),
    );
    if (!claimed) {
      void this.audit.record('code_failed', user.id, {
        label:
          purpose === AUTH_PURPOSE.VERIFY_EMAIL
            ? 'Email verification code'
            : 'Password reset code',
        privateGroup: false,
      });
      throw new UnauthorizedException('Invalid or expired code');
    }
    if (purpose === AUTH_PURPOSE.VERIFY_EMAIL) {
      const updated = await this.prisma.user.updateMany({
        where: { id: user.id, tokenVersion: user.tokenVersion },
        data: { emailVerified: true },
      });
      if (updated.count !== 1)
        throw new UnauthorizedException('Invalid or expired code');
      await this.audit.record('email_verified', user.id, {
        privateGroup: false,
      });
    }
    const needsContinuation =
      purpose === AUTH_PURPOSE.PASSWORD_RESET ||
      (!user.isActive && !user.passwordHash && !user.googleSubject);
    return needsContinuation ? { token: continuation } : null;
  }

  async completePassword(
    dto: CompletePasswordDto,
    purpose: AuthPurpose,
  ): Promise<void> {
    const passwordHash = await argon2.hash(dto.password, PASSWORD_HASH_OPTIONS);
    const tokenHash = AppUtilities.hashOpaqueToken(dto.token);
    const continuation = await this.tokens.consumeContinuation(
      tokenHash,
      purpose,
    );
    if (!continuation)
      throw new UnauthorizedException('Invalid or expired token');
    if (
      purpose === AUTH_PURPOSE.VERIFY_EMAIL &&
      this.config.get('app.environment', { infer: true }) === 'production'
    ) {
      const user = await this.prisma.user.findUnique({
        where: { id: continuation.userId },
        select: { email: true },
      });
      if (user && isDisposableEmail(user.email))
        throw new UnauthorizedException('Invalid or expired token');
    }
    const where =
      purpose === AUTH_PURPOSE.VERIFY_EMAIL
        ? {
            id: continuation.userId,
            tokenVersion: continuation.version,
            emailVerified: true,
            isActive: false,
            passwordHash: null,
            googleSubject: null,
          }
        : {
            id: continuation.userId,
            tokenVersion: continuation.version,
            emailVerified: true,
            isActive: true,
          };
    const updated = await this.prisma.user.updateMany({
      where,
      data: { passwordHash, isActive: true, tokenVersion: { increment: 1 } },
    });
    if (updated.count !== 1)
      throw new UnauthorizedException('Invalid or expired token');
    await this.audit.record(
      purpose === AUTH_PURPOSE.PASSWORD_RESET
        ? 'password_reset'
        : 'signup_complete',
      continuation.userId,
    );
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (
      !user?.passwordHash ||
      !(await argon2.verify(user.passwordHash, dto.currentPassword))
    ) {
      throw new UnauthorizedException('Invalid current password');
    }
    const passwordHash = await argon2.hash(
      dto.newPassword,
      PASSWORD_HASH_OPTIONS,
    );
    const updated = await this.prisma.user.updateMany({
      where: {
        id: userId,
        passwordHash: user.passwordHash,
        isActive: true,
        emailVerified: true,
      },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw new UnauthorizedException();
    await this.audit.record('password_change', userId);
  }

  private async queueChallenge(
    user: { id: string; tokenVersion: number } | undefined,
    purpose: AuthPurpose,
  ): Promise<'sent' | 'recent' | 'hourly-limit' | 'none'> {
    let challengeId: string = randomUUID();
    let created = false;
    let outcome: 'sent' | 'recent' | 'hourly-limit' | 'none' = 'none';
    if (user) {
      const result = await this.tokens.createChallenge(
        user.id,
        purpose,
        challengeId,
        user.tokenVersion,
      );
      created = result === 'created';
      outcome = created
        ? 'sent'
        : result === 'hourly-limit'
          ? 'hourly-limit'
          : 'recent';
      // Either way, a placeholder job is queued below, so the reply looks the same.
      if (!created) {
        challengeId = randomUUID();
        this.logger.log(
          result === 'hourly-limit'
            ? `No code sent to user ${user.id}: ${CODES_PER_HOUR} codes were already sent in the last hour`
            : `No code sent to user ${user.id}: one was sent less than a minute ago`,
        );
      }
    }
    try {
      await this.messages.queueCode(challengeId);
      if (created && user)
        this.logger.log(
          `Queued a ${purpose === AUTH_PURPOSE.VERIFY_EMAIL ? 'verification' : 'password reset'} code for user ${user.id}`,
        );
    } catch (error) {
      if (created && user) {
        await this.tokens.discardChallenge(user.id, purpose, challengeId);
      }
      throw error;
    }
    return outcome;
  }
}
