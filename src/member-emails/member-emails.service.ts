import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CalendarService } from '../calendar/calendar.service';
import type { CalendarItem } from '../calendar/calendar.service';
import { addDays } from '../calendar/recurrence';
import { frontendUrl } from '../common/frontend-url';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import {
  eventReminderEmailHtml,
  weeklySummaryEmailHtml,
} from '../messaging/email-templates';
import type { WeeklySummaryView } from '../messaging/email-templates';
import { MessagingService } from '../messaging/messaging.service';
import type { Message } from '../messaging/messaging.service';
import type {
  MemberEmailPreferencesDto,
  MemberEmailSettingsDto,
} from './member-emails.dto';
import { errorMessage } from '../common/errors';
import { ACTIVE_USER } from '../auth/active-user';
import { greetingName } from '../members/member-name';

const SETTINGS_ID = 'member-emails';
const DEFAULTS = {
  summaryEnabled: true,
  summaryDay: 6,
  summaryTime: '18:00',
  remindersEnabled: true,
};
/** How many members get their summary per run; the next run carries on. */
const BATCH = 50;
const WEEKDAYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
];

type Kind = 'summary' | 'reminders';
const KIND_CODE: Record<Kind, string> = { summary: 's', reminders: 'r' };

/** The UK date (YYYY-MM-DD), weekday (0 = Sunday) and time (HH:mm) of an instant. */
export function ukClock(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    day: WEEKDAYS.indexOf(String(parts.weekday).toUpperCase()),
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** Whether the summary is due: on the chosen weekday, from the chosen time (UK). */
export function summaryDue(
  settings: {
    summaryEnabled: boolean;
    summaryDay: number;
    summaryTime: string;
  },
  now: Date,
) {
  const clock = ukClock(now);
  return settings.summaryEnabled &&
    clock.day === settings.summaryDay &&
    clock.time >= settings.summaryTime
    ? clock.date
    : null;
}

const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

const excerpt = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 180 ? `${flat.slice(0, 180).trimEnd()}…` : flat;
};

/** An event's id from a calendar entry's id ("event-<id>-<date>"). */
const eventIdOf = (item: CalendarItem) =>
  /^event-(.+)-\d{4}-\d{2}-\d{2}$/.exec(item.id)?.[1] ?? null;

/**
 * Emails members choose to get: a weekly summary of their week (events, rota duties and new
 * announcements) and reminders before events. Both are off until a member turns them on; admins
 * choose when the summary goes and can pause either.
 */
@Injectable()
export class MemberEmailsService {
  private readonly logger = new Logger(MemberEmailsService.name);
  private sendingSummaries = false;
  private sendingReminders = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly calendar: CalendarService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  // ---- Settings and preferences ----

  async settings() {
    const saved = await this.prisma.memberEmailSettings.findUnique({
      where: { id: SETTINGS_ID },
    });
    const { summaryEnabled, summaryDay, summaryTime, remindersEnabled } =
      saved ?? DEFAULTS;
    return { summaryEnabled, summaryDay, summaryTime, remindersEnabled };
  }

  async saveSettings(dto: MemberEmailSettingsDto) {
    await this.prisma.memberEmailSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...DEFAULTS, ...dto },
      update: dto,
    });
    return this.settings();
  }

  async preferences(userId: string) {
    const [member, settings] = await Promise.all([
      this.prisma.member.findUnique({
        where: { userId },
        select: {
          emailsPaused: true,
          emailWeeklySummary: true,
          emailEventReminders: true,
        },
      }),
      this.settings(),
    ]);
    if (!member) throw new NotFoundException('Member profile not found');
    return {
      emailsOn: !member.emailsPaused,
      weeklySummary: member.emailWeeklySummary,
      eventReminders: member.emailEventReminders,
      summaryEnabled: settings.summaryEnabled,
      summaryDay: settings.summaryDay,
      summaryTime: settings.summaryTime,
      remindersEnabled: settings.remindersEnabled,
    };
  }

  async savePreferences(userId: string, dto: MemberEmailPreferencesDto) {
    const updated = await this.prisma.member.updateMany({
      where: { userId },
      data: {
        ...(dto.emailsOn === undefined ? {} : { emailsPaused: !dto.emailsOn }),
        ...(dto.weeklySummary === undefined
          ? {}
          : { emailWeeklySummary: dto.weeklySummary }),
        ...(dto.eventReminders === undefined
          ? {}
          : { emailEventReminders: dto.eventReminders }),
      },
    });
    if (!updated.count) throw new NotFoundException('Member profile not found');
    return this.preferences(userId);
  }

  // ---- Unsubscribe links ----

  private signature(memberId: string, kind: Kind) {
    const secret = this.config.get('newsletter.tokenSecret', { infer: true });
    if (!secret || secret.length < 32)
      throw new ServiceUnavailableException(
        'Email token secret is not configured',
      );
    return createHmac('sha256', secret)
      .update(`member-email:${memberId}:${kind}`)
      .digest('hex');
  }

  unsubscribeToken(memberId: string, kind: Kind) {
    return `${memberId}.${KIND_CODE[kind]}.${this.signature(memberId, kind)}`;
  }

  /** Turns one kind of email off from the link in it, without signing in. */
  async unsubscribe(token: string) {
    const [memberId, code, signature] = token.split('.');
    const kind = (Object.keys(KIND_CODE) as Kind[]).find(
      (key) => KIND_CODE[key] === code,
    );
    if (
      !kind ||
      !/^[0-9a-f-]{36}$/.test(memberId ?? '') ||
      !/^[0-9a-f]{64}$/.test(signature ?? '') ||
      !timingSafeEqual(
        Buffer.from(signature),
        Buffer.from(this.signature(memberId, kind)),
      )
    )
      throw new BadRequestException('Invalid unsubscribe link');
    await this.prisma.member.updateMany({
      where: { id: memberId },
      data:
        kind === 'summary'
          ? { emailWeeklySummary: false }
          : { emailEventReminders: false },
    });
    return { unsubscribed: kind };
  }

  private links(memberId: string, kind: Kind) {
    const site = frontendUrl();
    const base = site.startsWith('http') ? site : '';
    const unsubscribeUrl = `${base}/email/unsubscribe?token=${encodeURIComponent(this.unsubscribeToken(memberId, kind))}`;
    return {
      site: base || null,
      settingsUrl: base ? `${base}/portal/profile` : null,
      unsubscribeUrl,
      headers: base ? { 'List-Unsubscribe': `<${unsubscribeUrl}>` } : undefined,
    };
  }

  // ---- Weekly summary ----

  private recentAnnouncements(now: Date) {
    return this.prisma.announcement.findMany({
      where: {
        status: 'PUBLISHED',
        publishedAt: { gte: new Date(now.getTime() - 7 * 86_400_000) },
      },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: 10,
      select: { id: true, title: true, body: true },
    });
  }

  /** One member's summary for the week starting `today`, or null when there's nothing in it. */
  async summaryFor(
    member: { id: string; userId: string; firstName: string; email: string },
    today: string,
    announcements: { id: string; title: string; body: string }[],
    now = new Date(),
    sendEmpty = false,
  ): Promise<Message | null> {
    const items = await this.calendar.items(
      today,
      addDays(today, 6),
      member.userId,
    );
    const { site, settingsUrl, unsubscribeUrl, headers } = this.links(
      member.id,
      'summary',
    );
    const seen = new Set<string>();
    const oneOff = new Set<string>();
    const events: WeeklySummaryView['events'] = [];
    for (const item of items) {
      if (item.kind !== 'event') continue;
      const id = eventIdOf(item);
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      if (id && !item.repeats) oneOff.add(id);
      events.push({
        title: item.title,
        when: [shortDay(item.date), item.time].filter(Boolean).join(' · '),
        location: item.location,
        host: item.host ? `Hosted by ${item.host.name}` : null,
        url: site ? `${site}${item.path}` : null,
      });
    }
    const serving = items
      .filter((item) => item.kind === 'duty')
      .map((item) => ({ title: item.title, when: shortDay(item.date) }));
    const news = announcements.map((item) => ({
      title: item.title,
      excerpt: excerpt(item.body),
      url: site ? `${site}/announcements/${item.id}` : null,
    }));
    if (!sendEmpty && !events.length && !serving.length && !news.length)
      return null;
    // Only one-off events: weekly services would add a never-ending series to calendars.
    const ics = await this.calendar.eventsIcs([...oneOff], now);
    const lines = [
      `Hello ${member.firstName}, here's your week at Oasis of Life.`,
      ...(serving.length
        ? [
            '',
            "You're serving:",
            ...serving.map((s) => `- ${s.title} (${s.when})`),
          ]
        : []),
      ...(events.length
        ? [
            '',
            'Coming up this week:',
            ...events.map(
              (e) =>
                `- ${e.title}: ${e.when}${e.location ? `, ${e.location}` : ''}`,
            ),
          ]
        : []),
      ...(news.length
        ? [
            '',
            'Announcements:',
            ...news.map((n) => `- ${n.title}: ${n.excerpt}`),
          ]
        : []),
      ...(!events.length && !serving.length && !news.length
        ? ['', 'Nothing new this week. See you on Sunday!']
        : []),
      '',
      `Unsubscribe: ${unsubscribeUrl}`,
    ];
    return {
      to: member.email,
      subject: 'Your week at Oasis of Life',
      text: lines.join('\n'),
      html: weeklySummaryEmailHtml({
        firstName: member.firstName,
        events,
        serving,
        announcements: news,
        hasCalendar: Boolean(ics),
        settingsUrl,
        unsubscribeUrl,
      }),
      headers,
      attachments: ics
        ? [
            {
              filename: 'this-week.ics',
              content: Buffer.from(ics),
              contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
            },
          ]
        : undefined,
    };
  }

  private recipients(where: object) {
    return {
      ...where,
      // Turning emails off keeps their choices for each, for when they turn them back on.
      emailsPaused: false,
      user: { ...ACTIVE_USER, deletedAt: null },
    };
  }

  /** On the chosen day and from the chosen time, sends each member who opted in their summary, once. */
  @Cron(CronExpression.EVERY_MINUTE)
  async sendDueSummaries(now = new Date()) {
    if (this.sendingSummaries) return;
    this.sendingSummaries = true;
    try {
      const today = summaryDue(await this.settings(), now);
      if (!today) return;
      const notToday = {
        OR: [{ summarySentOn: null }, { summarySentOn: { not: today } }],
      };
      const members = await this.prisma.member.findMany({
        where: this.recipients({ emailWeeklySummary: true, ...notToday }),
        select: {
          id: true,
          userId: true,
          firstName: true,
          title: true,
          addressByTitle: true,
          user: { select: { email: true } },
        },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      if (!members.length) return;
      const send = await this.messaging.prepare();
      const announcements = await this.recentAnnouncements(now);
      for (const member of members) {
        // Claim first, so a member never gets two in a week, even with two servers.
        const claimed = await this.prisma.member.updateMany({
          where: { id: member.id, ...notToday },
          data: { summarySentOn: today },
        });
        if (!claimed.count) continue;
        try {
          const message = await this.summaryFor(
            {
              id: member.id,
              userId: member.userId,
              // "Deacon David" when they chose to be addressed by their title.
              firstName: greetingName(member),
              email: member.user.email,
            },
            today,
            announcements,
            now,
          );
          if (message) await send(message);
        } catch (error) {
          this.logger.error(
            `Weekly summary not sent to a member: ${errorMessage(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.error(`Weekly summaries stopped: ${errorMessage(error)}`);
    } finally {
      this.sendingSummaries = false;
    }
  }

  /** Sends the signed-in admin their own summary now, to see what members get. */
  async sendTestSummary(userId: string, now = new Date()) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: {
        id: true,
        firstName: true,
        title: true,
        addressByTitle: true,
        user: { select: { email: true } },
      },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    const message = await this.summaryFor(
      {
        id: member.id,
        userId,
        firstName: greetingName(member),
        email: member.user.email,
      },
      ukClock(now).date,
      await this.recentAnnouncements(now),
      now,
      true,
    );
    const send = await this.messaging.prepare();
    await send({ ...message!, subject: `[Test] ${message!.subject}` });
    return { sentTo: member.user.email };
  }

  // ---- Event reminders ----

  /**
   * Emails members who chose event reminders, once the in-app reminder has gone out (a day
   * before, or the evening before for events without a time), with the event as a calendar file.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async sendDueReminders(now = new Date()) {
    if (this.sendingReminders) return;
    this.sendingReminders = true;
    try {
      const due = await this.prisma.eventReminder.findMany({
        where: { emailedAt: null },
        orderBy: { createdAt: 'asc' },
        take: 20,
        select: { eventId: true },
      });
      if (!due.length) return;
      const { remindersEnabled } = await this.settings();
      for (const { eventId } of due) {
        const claimed = await this.prisma.eventReminder.updateMany({
          where: { eventId, emailedAt: null },
          data: { emailedAt: now },
        });
        if (!claimed.count || !remindersEnabled) continue;
        try {
          await this.emailReminder(eventId, now);
        } catch (error) {
          this.logger.error(
            `Event reminder emails not sent: ${errorMessage(error)}`,
          );
        }
      }
    } finally {
      this.sendingReminders = false;
    }
  }

  private async emailReminder(eventId: string, now: Date) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        department: { select: { name: true } },
        group: { select: { name: true } },
      },
    });
    // The in-app reminder is claimed for every event; emails follow the event's own setting.
    if (
      !event ||
      event.status !== 'PUBLISHED' ||
      !event.sendReminder ||
      event.repeat
    )
      return;
    // A department's or group's event goes to its members; others to everyone who opted in.
    const audience = event.departmentId
      ? { departments: { some: { departmentId: event.departmentId } } }
      : event.groupId
        ? { groups: { some: { groupId: event.groupId } } }
        : {};
    const members = await this.prisma.member.findMany({
      where: this.recipients({ emailEventReminders: true, ...audience }),
      select: { id: true, user: { select: { email: true } } },
    });
    if (!members.length) return;
    const [send, ics] = await Promise.all([
      this.messaging.prepare(),
      this.calendar.eventsIcs([event.id], now),
    ]);
    const when = [
      event.endDate
        ? `${shortDay(event.date)} – ${shortDay(event.endDate)}`
        : shortDay(event.date),
      event.times,
    ]
      .filter(Boolean)
      .join(' · ');
    const host = event.department?.name ?? event.group?.name;
    for (const member of members) {
      const { site, settingsUrl, unsubscribeUrl, headers } = this.links(
        member.id,
        'reminders',
      );
      const url = site
        ? event.groupId || event.departmentId
          ? `${site}/portal/calendar`
          : `${site}/events/${event.id}`
        : null;
      try {
        await send({
          to: member.user.email,
          subject: `Reminder: ${event.title}, ${when}`,
          text: [
            `Reminder: ${event.title}`,
            when,
            event.location ?? '',
            url ?? '',
            '',
            `Unsubscribe: ${unsubscribeUrl}`,
          ]
            .filter((line, index) => line || index > 3)
            .join('\n'),
          html: eventReminderEmailHtml({
            title: event.title,
            when,
            location: event.location,
            host: host ? `Hosted by ${host}` : null,
            description: event.description ? excerpt(event.description) : null,
            url,
            settingsUrl,
            unsubscribeUrl,
          }),
          headers,
          attachments: ics
            ? [
                {
                  filename: 'event.ics',
                  content: Buffer.from(ics),
                  contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
                },
              ]
            : undefined,
        });
      } catch (error) {
        this.logger.error(
          `Event reminder email not sent to a member: ${errorMessage(error)}`,
        );
      }
    }
  }
}
