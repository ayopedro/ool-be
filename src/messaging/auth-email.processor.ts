import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { randomInt } from 'node:crypto';
import { AppUtilities } from '../common/app.utilities';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import { MessagingService } from './messaging.service';
import { AuthTokenStore } from '../auth/auth-token.store';
import { AUTH_PURPOSE } from '../auth/auth.constants';
import { authenticationEmailHtml } from './email-templates';

export const AUTH_EMAIL_QUEUE = 'auth-email';

@Processor(AUTH_EMAIL_QUEUE)
export class AuthEmailProcessor extends WorkerHost {
  private readonly logger = new Logger(AuthEmailProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly messaging: MessagingService,
    private readonly tokens: AuthTokenStore,
  ) {
    super();
  }

  async process(job: Job<{ challengeId: string }>): Promise<void> {
    const challenge = await this.tokens.getChallenge(job.data.challengeId);
    // Placeholder jobs (no account, or one not waiting for a code) end here: see AuthFlowService.
    if (!challenge) return;
    const user = await this.prisma.user.findUnique({
      where: { id: challenge.userId },
      select: { email: true },
    });
    if (!user) {
      this.logger.warn(`Email job ${job.id}: the account no longer exists`);
      return;
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = AppUtilities.hashVerificationCode(
      challenge.id,
      code,
      this.config.get('auth.codeSecret', { infer: true }),
    );
    if (!(await this.tokens.setCode(challenge, codeHash))) {
      this.logger.log(
        `Email job ${job.id}: skipped, a newer code was requested or this one expired`,
      );
      return;
    }

    const isVerification = challenge.purpose === AUTH_PURPOSE.VERIFY_EMAIL;
    await this.messaging.sendAuth({
      to: user.email,
      subject: isVerification ? 'Verify your email' : 'Reset your password',
      text: `Your ${isVerification ? 'verification' : 'password reset'} code is ${code}. It expires in 10 minutes. Never share it.`,
      html: authenticationEmailHtml(isVerification, code),
    });
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error): void {
    this.logger.error(
      `Email job ${job?.id ?? 'unknown'} failed: ${error.message}`,
    );
  }
}
