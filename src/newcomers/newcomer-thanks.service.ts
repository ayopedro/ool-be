import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { frontendUrl } from '../common/frontend-url';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { newcomerThanksEmailHtml } from '../messaging/email-templates';
import { MessagingService } from '../messaging/messaging.service';
import { ukClock } from '../member-emails/member-emails.service';

/** Sunday, from 6pm UK time. */
export const THANKS_DAY = 0;
export const THANKS_TIME = '18:00';
/** Who counts as this week's visitors: added in the last 7 days. */
const WINDOW_MS = 7 * 86_400_000;
/** How many go per run; the next run carries on. */
const BATCH = 50;

/** Whether the thank-you emails are due (Sunday, from 6pm UK time). */
export function thanksDue(now: Date) {
  const clock = ukClock(now);
  return clock.day === THANKS_DAY && clock.time >= THANKS_TIME;
}

/**
 * Every Sunday at 6pm, thanks the week's first-time visitors for coming, once each. Only
 * people who gave an email address, and not anyone who has told us they're not interested.
 */
@Injectable()
export class NewcomerThanksService {
  private readonly logger = new Logger(NewcomerThanksService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
  ) {}

  private due(now: Date) {
    return {
      thankedAt: null,
      email: { not: null },
      status: { not: 'NOT_INTERESTED' },
      createdAt: { gte: new Date(now.getTime() - WINDOW_MS), lte: now },
    } satisfies Prisma.NewcomerWhereInput;
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async sendDue(now = new Date()) {
    if (this.running || !thanksDue(now)) return;
    this.running = true;
    try {
      const where = this.due(now);
      const people = await this.prisma.newcomer.findMany({
        where,
        select: { id: true, firstName: true, email: true },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      });
      if (!people.length) return;
      const send = await this.messaging.prepare();
      for (const person of people) {
        // Claim first, so nobody is thanked twice, even with two servers.
        const claimed = await this.prisma.newcomer.updateMany({
          where: { id: person.id, ...where },
          data: { thankedAt: now },
        });
        if (!claimed.count || !person.email) continue;
        try {
          await send(newcomerThanks(person.firstName, person.email));
        } catch (error) {
          this.logger.warn(
            `Thank-you email not sent to a newcomer: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.error(
        `Newcomer thank-you emails stopped: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }
}

/** The thank-you email for one visitor. */
export function newcomerThanks(firstName: string, email: string) {
  const site = frontendUrl();
  const base = site.startsWith('http') ? site : null;
  const newUrl = base ? `${base}/new` : null;
  const signupUrl = base ? `${base}/signup` : null;
  const privacyUrl = base ? `${base}/privacy` : null;
  const text = [
    `Thank you for joining us, ${firstName}!`,
    '',
    'It was a joy to have you at Oasis of Life. We hope you felt at home, and that God met with you.',
    'We’d love to see you again. We meet every Sunday, and there’s plenty happening during the week too: house fellowships, groups and prayer.',
    ...(newUrl ? ['', `Find out what’s next: ${newUrl}`] : []),
    ...(signupUrl
      ? [`Join Oasis Connect, our members’ space: ${signupUrl}`]
      : []),
    '',
    'God bless you,',
    'The Oasis of Life welcome team',
    '',
    `You’re getting this because you gave us your details when you visited. We keep them so our welcome team can stay in touch${privacyUrl ? ` (see ${privacyUrl})` : ''}. If you’d rather we didn’t, just reply and let us know.`,
  ].join('\n');
  return {
    to: email,
    subject: 'Thank you for joining us at Oasis of Life',
    text,
    html: newcomerThanksEmailHtml({ firstName, newUrl, signupUrl, privacyUrl }),
  };
}
