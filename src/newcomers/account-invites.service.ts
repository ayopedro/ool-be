import {
  BadRequestException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { AppUtilities } from '../common/app.utilities';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import { PASSWORD_HASH_OPTIONS } from '../auth/auth.constants';
import { MessagingService } from '../messaging/messaging.service';
import { inviteEmailHtml } from '../messaging/email-templates';

const INVITE_DAYS = 14;

/**
 * Accounts the church creates for someone (e.g. a new member). They get an email with a link to
 * choose a password, which also confirms their email address.
 */
@Injectable()
export class AccountInvitesService {
  private readonly logger = new Logger(AccountInvitesService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService)
    private readonly config: ConfigService<AppConfig, true>,
    @Inject(MessagingService) private readonly messaging: MessagingService,
  ) {}

  private link(token: string) {
    const raw = this.config.get('newsletter.frontendUrl', { infer: true });
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new ServiceUnavailableException(
        'Set NEWSLETTER_FRONTEND_URL so invitation links point at the website',
      );
    }
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/welcome/${token}`;
    url.search = '';
    url.hash = '';
    return url.toString();
  }

  /**
   * Finds or creates an account for this person and emails them an invitation. People who already
   * have a working account aren't invited again. Returns the user id and what happened.
   */
  async inviteOrLink(person: {
    email: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
  }): Promise<{ userId: string; status: 'invited' | 'existing' }> {
    const email = person.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        isActive: true,
        passwordHash: true,
        googleSubject: true,
      },
    });
    if (
      existing &&
      (existing.isActive || existing.passwordHash || existing.googleSubject)
    )
      return { userId: existing.id, status: 'existing' };
    const user =
      existing ??
      (await this.prisma.user.create({
        data: {
          email,
          isActive: false,
          role: { connect: { name: 'member' } },
          member: {
            create: {
              firstName: person.firstName,
              lastName: person.lastName,
              phone: person.phone ?? null,
            },
          },
        },
        select: { id: true },
      }));
    await this.send(user.id, email, person.firstName);
    return { userId: user.id, status: 'invited' };
  }

  private async send(userId: string, email: string, firstName: string) {
    const token = randomBytes(32).toString('base64url');
    const link = this.link(token);
    await this.prisma.$transaction([
      // A new link replaces any earlier one.
      this.prisma.accountInvite.deleteMany({ where: { userId, usedAt: null } }),
      this.prisma.accountInvite.create({
        data: {
          userId,
          tokenHash: AppUtilities.hashOpaqueToken(token),
          expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
        },
      }),
    ]);
    try {
      await this.messaging.sendAuth({
        to: email,
        subject: 'Welcome to Oasis of Life: finish your profile',
        text: `Welcome to Oasis of Life, ${firstName}! Choose a password to finish your profile: ${link}\n\nThis link works for ${INVITE_DAYS} days.`,
        html: inviteEmailHtml(firstName, link),
      });
    } catch (error) {
      this.logger.error(
        `Invitation email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ServiceUnavailableException(
        'The invitation email could not be sent. Check the email settings and try again.',
      );
    }
  }

  private async find(token: string) {
    const invite = await this.prisma.accountInvite.findUnique({
      where: { tokenHash: AppUtilities.hashOpaqueToken(token) },
      select: {
        id: true,
        usedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            isActive: true,
            passwordHash: true,
            member: { select: { firstName: true } },
          },
        },
      },
    });
    if (
      !invite ||
      invite.usedAt ||
      invite.expiresAt < new Date() ||
      invite.user.passwordHash
    )
      throw new GoneException(
        'This link has expired or been used. Ask the church for a new one, or reset your password.',
      );
    return invite;
  }

  /** Who the link is for, so the welcome page can greet them. */
  async describe(token: string) {
    const invite = await this.find(token);
    return {
      email: invite.user.email,
      firstName: invite.user.member?.firstName ?? null,
    };
  }

  /** Sets their password, confirms their email and opens the account. */
  async accept(token: string, password: string) {
    const invite = await this.find(token);
    const passwordHash = await argon2.hash(password, PASSWORD_HASH_OPTIONS);
    const [updated] = await this.prisma.$transaction([
      this.prisma.user.updateMany({
        where: { id: invite.user.id, passwordHash: null },
        data: {
          passwordHash,
          isActive: true,
          emailVerified: true,
          tokenVersion: { increment: 1 },
        },
      }),
      this.prisma.accountInvite.update({
        where: { id: invite.id },
        data: { usedAt: new Date() },
      }),
    ]);
    if (updated.count !== 1)
      throw new BadRequestException('This account already has a password');
    return { email: invite.user.email };
  }
}
