import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { frontendUrl } from '../common/frontend-url';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { signupReminderEmailHtml } from '../messaging/email-templates';
import { MessagingService } from '../messaging/messaging.service';

const DAY = 86_400_000;
/** The first reminder, this many days after they start. */
export const FIRST_REMINDER_DAYS = 2;
/** The last reminder, a week before their details are deleted. */
export const FINAL_REMINDER_DAYS = 23;
/** Unfinished sign-ups are deleted after this many days. */
export const REMOVE_AFTER_DAYS = 30;
/** How long after the last reminder before the next step, so a backlog isn't rushed. */
const GAP_DAYS = { second: 3, removal: 7 };
/** How many people each step handles per run; the next run carries on. */
const BATCH = 50;

/**
 * Someone who started signing up but never finished: they haven't set a password or signed
 * in with Google. Accounts the church created (with an invitation) are left to the team.
 */
export const UNFINISHED_SIGNUP = {
  isActive: false,
  passwordHash: null,
  googleSubject: null,
  deletedAt: null,
  isSuperAdmin: false,
  accountInvites: { none: {} },
} satisfies Prisma.UserWhereInput;

const longDate = (date: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/London',
  }).format(date);

/**
 * Nudges people who start signing up but don't finish, and deletes what they gave us after
 * 30 days: a reminder after 2 days, a last one a week before, then removal.
 */
@Injectable()
export class SignupRemindersService {
  private readonly logger = new Logger(SignupRemindersService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async run(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      await this.remind(now, 'first');
      await this.remind(now, 'final');
      await this.removeExpired(now);
    } catch (error) {
      this.logger.error(
        `Sign-up reminders stopped: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }

  private due(now: Date, step: 'first' | 'final' | 'removal') {
    const ago = (days: number) => new Date(now.getTime() - days * DAY);
    if (step === 'first')
      return {
        ...UNFINISHED_SIGNUP,
        signupReminders: 0,
        createdAt: { lte: ago(FIRST_REMINDER_DAYS) },
        OR: [
          { signupRemindedAt: null },
          { signupRemindedAt: { lte: ago(FIRST_REMINDER_DAYS) } },
        ],
      } satisfies Prisma.UserWhereInput;
    if (step === 'final')
      return {
        ...UNFINISHED_SIGNUP,
        signupReminders: 1,
        createdAt: { lte: ago(FINAL_REMINDER_DAYS) },
        signupRemindedAt: { lte: ago(GAP_DAYS.second) },
      } satisfies Prisma.UserWhereInput;
    return {
      ...UNFINISHED_SIGNUP,
      signupReminders: { gte: 2 },
      createdAt: { lte: ago(REMOVE_AFTER_DAYS) },
      signupRemindedAt: { lte: ago(GAP_DAYS.removal) },
    } satisfies Prisma.UserWhereInput;
  }

  private async remind(now: Date, step: 'first' | 'final') {
    const where = this.due(now, step);
    const people = await this.prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        member: { select: { firstName: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    for (const person of people) {
      // Claim first, so nobody gets the same reminder twice, even with two servers.
      const claimed = await this.prisma.user.updateMany({
        where: { id: person.id, ...where },
        data: {
          signupReminders: step === 'first' ? 1 : 2,
          signupRemindedAt: now,
        },
      });
      if (!claimed.count) continue;
      try {
        await this.messaging.sendAuth(
          signupReminder({
            email: person.email,
            firstName: person.member?.firstName ?? null,
            final: step === 'final',
            // The last reminder promises at least a week.
            removeOn:
              step === 'final'
                ? new Date(now.getTime() + GAP_DAYS.removal * DAY)
                : null,
          }),
        );
      } catch (error) {
        this.logger.warn(
          `Sign-up reminder not sent: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async removeExpired(now: Date) {
    const where = this.due(now, 'removal');
    const people = await this.prisma.user.findMany({
      where,
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    let removed = 0;
    for (const person of people) {
      try {
        // Checked again as it's deleted, in case they finished signing up meanwhile.
        const result = await this.prisma.user.deleteMany({
          where: { id: person.id, ...where },
        });
        removed += result.count;
      } catch (error) {
        this.logger.warn(
          `Unfinished sign-up not removed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (removed)
      this.logger.log(`Removed ${removed} unfinished sign-up(s) after 30 days`);
  }
}

/** The "finish signing up" email. */
export function signupReminder(view: {
  email: string;
  firstName: string | null;
  final: boolean;
  removeOn: Date | null;
}) {
  const site = frontendUrl();
  const base = site.startsWith('http') ? site : '';
  const link = `${base}/signup?verify=1&email=${encodeURIComponent(view.email)}`;
  const removeOn = view.removeOn ? longDate(view.removeOn) : null;
  const greeting = view.firstName ? `Hello ${view.firstName},` : 'Hello,';
  const text = [
    greeting,
    '',
    'You started creating an account on Oasis Connect, the Oasis of Life members’ space, but didn’t finish.',
    `Finish signing up here, and we’ll send you a new code: ${link}`,
    ...(removeOn
      ? [
          '',
          `If you don’t finish by ${removeOn}, we’ll delete the details you gave us. You can always sign up again later.`,
        ]
      : []),
    '',
    'If this wasn’t you, you can ignore this email.',
  ].join('\n');
  return {
    to: view.email,
    subject: view.final
      ? 'Last reminder: finish creating your Oasis Connect account'
      : 'Finish creating your Oasis Connect account',
    text,
    html: signupReminderEmailHtml({
      firstName: view.firstName,
      link,
      removeOn,
    }),
  };
}
