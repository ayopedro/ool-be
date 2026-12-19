import {
  childBirthdayItems,
  childBirthdays,
} from '../children/child-birthdays';
import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { frontendUrl } from '../common/frontend-url';
import { upcomingCelebrations } from '../members/celebrations';
import { RostersService } from '../rosters/rosters.service';
import type { RosterTeam } from '../rosters/rosters.service';
import { buildCalendar, type IcsEvent } from './ics';
import { birthdayOf } from '../personal-data/birth-date';
import {
  addDays,
  daysBetween,
  dayToTime,
  localTime,
  occurrences,
  rrule,
  stillOn,
  withReplacements,
} from './recurrence';

const TIMEZONE = 'Europe/London';
const MAX_DAYS = 100;
const HOST = {
  department: { select: { name: true, slug: true } },
  group: { select: { name: true, slug: true, isPrivate: true } },
  replaces: { select: { title: true } },
  replacements: { select: { date: true } },
} as const;

export type CalendarKind =
  'event' | 'fellowship' | 'duty' | 'birthday' | 'anniversary';

export type CalendarItem = {
  id: string;
  kind: CalendarKind;
  date: string;
  title: string;
  /** How the time reads, e.g. "9am & 11am". Null for all-day entries. */
  time: string | null;
  /** Local start time (HH:mm), for ordering within a day. */
  sortTime: string | null;
  location: string | null;
  /** Where to read more on the website. */
  path: string;
  host: {
    kind: 'department' | 'group' | 'fellowship';
    name: string;
    path: string;
  } | null;
  isCsr: boolean;
  repeats: boolean;
  /** The regular event this special one takes the place of, e.g. "Sunday service". */
  replaces: string | null;
  /** Only members of its department, group or fellowship can see it. */
  private: boolean;
  /** It's from one of the viewer's departments, groups or fellowships, or their own celebration. */
  mine: boolean;
  /** Only on a child's birthday: the parents to send wishes to. */
  child?: { parents: { memberId: string; name: string }[] };
  /** Only on a couple's anniversary: both spouses, to send wishes to. */
  couple?: { memberId: string; name: string }[];
};

function sortItems(items: CalendarItem[]) {
  return items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.sortTime ?? '').localeCompare(b.sortTime ?? '') ||
      a.title.localeCompare(b.title),
  );
}

type MemberContext = {
  memberId: string;
  departmentIds: string[];
  groupIds: string[];
  fellowships: {
    id: string;
    slug: string;
    name: string;
    meetingDayOfWeek: number;
    meetingStartTime: string;
    timezone: string;
    meetingMode: 'ONLINE' | 'IN_PERSON' | 'HYBRID';
    venueName: string | null;
    area: string;
  }[];
};

type HostedEvent = Prisma.EventGetPayload<{ include: typeof HOST }>;

function timeLabel(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'pm' : 'am';
  const hour = hours % 12 || 12;
  return minutes
    ? `${hour}:${String(minutes).padStart(2, '0')}${suffix}`
    : `${hour}${suffix}`;
}

function fellowshipPlace(fellowship: MemberContext['fellowships'][number]) {
  if (fellowship.meetingMode === 'ONLINE') return 'Online';
  const place = fellowship.venueName || fellowship.area;
  return fellowship.meetingMode === 'HYBRID' ? `${place} and online` : place;
}

/** Dates in a range that fall on a weekday (0 = Sunday). */
function weekdaysBetween(from: string, to: string, weekday: number) {
  const first = new Date(dayToTime(from)).getUTCDay();
  const dates: string[] = [];
  for (
    let date = addDays(from, (weekday - first + 7) % 7);
    date <= to;
    date = addDays(date, 7)
  )
    dates.push(date);
  return dates;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * The church calendar. Everyone sees church-wide events and those departments and groups
 * shared on the website; signed-in members also see their own departments', groups' and
 * fellowships' meetings, and the birthdays and anniversaries members chose to share.
 */
@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rosters: RostersService,
  ) {}

  private async context(where: Prisma.MemberWhereUniqueInput) {
    const member = await this.prisma.member.findUnique({
      where,
      select: {
        id: true,
        departments: {
          where: { department: { archived: false } },
          select: { departmentId: true },
        },
        groups: {
          where: { group: { archivedAt: null } },
          select: { groupId: true },
        },
        fellowships: {
          select: {
            fellowship: {
              select: {
                id: true,
                slug: true,
                name: true,
                meetingDayOfWeek: true,
                meetingStartTime: true,
                timezone: true,
                meetingMode: true,
                venueName: true,
                area: true,
              },
            },
          },
        },
        ledFellowships: {
          select: {
            id: true,
            slug: true,
            name: true,
            meetingDayOfWeek: true,
            meetingStartTime: true,
            timezone: true,
            meetingMode: true,
            venueName: true,
            area: true,
          },
        },
      },
    });
    if (!member) return null;
    const fellowships = new Map(
      [
        ...member.fellowships.map((item) => item.fellowship),
        ...member.ledFellowships,
      ].map((fellowship) => [fellowship.id, fellowship]),
    );
    return {
      memberId: member.id,
      departmentIds: member.departments.map((item) => item.departmentId),
      groupIds: member.groups.map((item) => item.groupId),
      fellowships: [...fellowships.values()],
    } satisfies MemberContext;
  }

  private visibleEvents(context: MemberContext | null): Prisma.EventWhereInput {
    // Department and group events are public only when shared, from a team still running.
    const shared: Prisma.EventWhereInput[] = [
      { departmentId: null, groupId: null },
      { showOnWebsite: true, department: { archived: false } },
      { showOnWebsite: true, group: { archivedAt: null, isPrivate: false } },
    ];
    if (context) {
      if (context.departmentIds.length)
        shared.push({ departmentId: { in: context.departmentIds } });
      if (context.groupIds.length)
        shared.push({ groupId: { in: context.groupIds } });
    }
    return { status: 'PUBLISHED', OR: shared };
  }

  private happeningBetween(from: string, to: string): Prisma.EventWhereInput {
    return {
      OR: [
        {
          repeat: null,
          date: { lte: to },
          OR: [{ date: { gte: from } }, { endDate: { gte: from } }],
        },
        {
          repeat: { not: null },
          date: { lte: to },
          OR: [{ repeatUntil: null }, { repeatUntil: { gte: from } }],
        },
      ],
    };
  }

  private host(event: HostedEvent, signedIn: boolean) {
    const base = signedIn ? '/portal' : '';
    if (event.department)
      return {
        kind: 'department' as const,
        name: event.department.name,
        path: `${base}/departments/${event.department.slug}`,
      };
    if (event.group?.slug)
      return {
        kind: 'group' as const,
        name: event.group.name,
        path: `${base}/groups/${event.group.slug}`,
      };
    return null;
  }

  private isPrivate(event: HostedEvent) {
    return Boolean(
      (event.departmentId || event.groupId) &&
      (!event.showOnWebsite || event.group?.isPrivate),
    );
  }

  private eventItems(
    events: HostedEvent[],
    from: string,
    to: string,
    context: Pick<MemberContext, 'departmentIds' | 'groupIds'> | null,
  ) {
    const items: CalendarItem[] = [];
    for (const event of events) {
      const host = this.host(event, Boolean(context));
      const hidden = this.isPrivate(event);
      const sortTime = event.startsAt
        ? localTime(event.startsAt, event.startTimezone ?? TIMEZONE)
        : null;
      const mine = Boolean(
        context &&
        ((event.departmentId &&
          context.departmentIds.includes(event.departmentId)) ||
          (event.groupId && context.groupIds.includes(event.groupId))),
      );
      for (const date of occurrences(withReplacements(event), from, to))
        items.push({
          id: `event-${event.id}-${date}`,
          kind: 'event',
          date,
          title: event.title,
          time: event.times || null,
          sortTime,
          location: event.location,
          path: hidden && host ? host.path : `/events/${event.id}`,
          host,
          isCsr: event.isCsr,
          repeats: Boolean(event.repeat),
          replaces: event.replaces?.title ?? null,
          private: hidden,
          mine,
        });
    }
    return items;
  }

  private checkRange(from: string, to: string) {
    if (to < from)
      throw new BadRequestException('`to` must not be before `from`');
    if (daysBetween(from, to) > MAX_DAYS)
      throw new BadRequestException(
        `Ask for at most ${MAX_DAYS} days at a time`,
      );
  }

  /**
   * One department's or group's own calendar: all its events (shared or not) and everyone's
   * rota duties. The caller checks the viewer may see the team.
   */
  async teamItems(
    team: RosterTeam,
    from: string,
    to: string,
  ): Promise<CalendarItem[]> {
    this.checkRange(from, to);
    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          team.kind === 'department'
            ? { departmentId: team.id }
            : { groupId: team.id },
          this.happeningBetween(from, to),
        ],
      },
      include: HOST,
    });
    const member = { departmentIds: [] as string[], groupIds: [] as string[] };
    if (team.kind === 'department') member.departmentIds.push(team.id);
    else member.groupIds.push(team.id);
    const items = this.eventItems(events, from, to, member);
    for (const duty of await this.rosters.teamDuties(team, from, to))
      items.push({
        id: `duty-${team.id}-${duty.date}-${duty.role}`,
        kind: 'duty',
        date: duty.date,
        title: `${duty.role}: ${duty.name}`,
        time: null,
        sortTime: null,
        location: null,
        path: '',
        host: null,
        isCsr: false,
        repeats: false,
        replaces: null,
        private: true,
        mine: false,
      });
    return sortItems(items);
  }

  async items(
    from: string,
    to: string,
    userId?: string,
  ): Promise<CalendarItem[]> {
    this.checkRange(from, to);
    const context = userId ? await this.context({ userId }) : null;
    const events = await this.prisma.event.findMany({
      where: {
        AND: [this.visibleEvents(context), this.happeningBetween(from, to)],
      },
      include: HOST,
    });

    const items = this.eventItems(events, from, to, context);

    if (context) {
      for (const fellowship of context.fellowships)
        for (const date of weekdaysBetween(
          from,
          to,
          fellowship.meetingDayOfWeek,
        ))
          items.push({
            id: `fellowship-${fellowship.id}-${date}`,
            kind: 'fellowship',
            date,
            title: fellowship.name,
            time: timeLabel(fellowship.meetingStartTime),
            sortTime: fellowship.meetingStartTime,
            location: fellowshipPlace(fellowship),
            path: `/portal/fellowships/${fellowship.id}`,
            host: null,
            isCsr: false,
            repeats: true,
            replaces: null,
            private: true,
            mine: true,
          });

      for (const duty of await this.rosters.dutiesFor(
        context.memberId,
        from,
        to,
      )) {
        const path = `/portal/${duty.team.kind}s/${duty.team.slug}`;
        items.push({
          id: `duty-${duty.team.id}-${duty.date}-${duty.role}`,
          kind: 'duty',
          date: duty.date,
          title: `On the rota: ${duty.role}`,
          time: null,
          sortTime: null,
          location: null,
          path,
          host: { kind: duty.team.kind, name: duty.team.name, path },
          isCsr: false,
          repeats: false,
          replaces: null,
          private: true,
          mine: true,
        });
      }

      const members = await this.prisma.member.findMany({
        where: {
          celebrationsVisible: true,
          user: { isActive: true, emailVerified: true, isSuspended: false },
          OR: [{ birthMonth: { not: null } }, { weddingDate: { not: null } }],
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          birthMonth: true,
          birthDay: true,
          weddingDate: true,
          spouseId: true,
        },
      });
      for (const celebration of upcomingCelebrations(
        members.map((member) => ({
          ...member,
          dateOfBirth: birthdayOf(member),
        })),
        new Date(dayToTime(from)),
        daysBetween(from, to),
      )) {
        const birthday = celebration.type === 'BIRTHDAY';
        items.push({
          id: `${birthday ? 'birthday' : 'anniversary'}-${celebration.memberId}-${celebration.date}`,
          kind: birthday ? 'birthday' : 'anniversary',
          date: celebration.date,
          title: `${celebration.name}’s ${birthday ? 'birthday' : 'wedding anniversary'}`,
          time: null,
          sortTime: null,
          location: null,
          path: `/portal/people/${celebration.memberId}`,
          host: null,
          isCsr: false,
          repeats: false,
          replaces: null,
          private: true,
          mine:
            celebration.memberId === context.memberId ||
            celebration.partner?.memberId === context.memberId,
          ...(celebration.partner
            ? {
                couple: [
                  {
                    memberId: celebration.memberId,
                    name: `${celebration.firstName} ${celebration.lastName}`,
                  },
                  {
                    memberId: celebration.partner.memberId,
                    name: `${celebration.partner.firstName} ${celebration.partner.lastName}`,
                  },
                ],
              }
            : {}),
        });
      }

      // Children this member looks after, and those whose parents shared their birthday.
      items.push(
        ...childBirthdayItems(
          await childBirthdays(
            this.prisma,
            context.memberId,
            new Date(dayToTime(from)),
            daysBetween(from, to),
          ),
        ),
      );
    }

    return sortItems(items);
  }

  private link(path: string) {
    const base = frontendUrl();
    return base.startsWith('http') ? `${base}${path}` : null;
  }

  private icsEvent(event: HostedEvent, signedIn: boolean): IcsEvent {
    const time = event.startsAt
      ? localTime(event.startsAt, event.startTimezone ?? TIMEZONE)
      : null;
    const host = this.host(event, signedIn);
    const path =
      this.isPrivate(event) && host ? host.path : `/events/${event.id}`;
    return {
      uid: `event-${event.id}@oasis-of-life`,
      title: event.title,
      date: event.date,
      time,
      timezone: event.startTimezone ?? TIMEZONE,
      endDate: event.repeat ? null : event.endDate,
      durationMinutes:
        event.durationMinutes ??
        // Starts at a time and runs over several days: until the end of its last day.
        (time && event.endDate && !event.repeat
          ? daysBetween(event.date, event.endDate) * 1440 +
            1440 -
            (Number(time.slice(0, 2)) * 60 + Number(time.slice(3)))
          : 60),
      description: [
        host ? `Hosted by ${host.name}` : null,
        event.replaces ? `Instead of the usual ${event.replaces.title}` : null,
        event.description,
      ]
        .filter(Boolean)
        .join('\n\n'),
      location: event.location,
      url: this.link(path),
      rrule: rrule(event, Boolean(time)),
      exdates: event.repeat ? withReplacements(event).skipDates : [],
    };
  }

  /** A calendar file (.ics) for some events, to attach to an email. Null when none are found. */
  async eventsIcs(ids: string[], now = new Date()) {
    if (!ids.length) return null;
    const events = await this.prisma.event.findMany({
      where: { id: { in: ids }, status: 'PUBLISHED' },
      include: HOST,
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    if (!events.length) return null;
    return buildCalendar(
      'Oasis of Life',
      events.map((event) => this.icsEvent(event, true)),
      now,
    );
  }

  /** Events still to come, or recently past, for calendar subscriptions. */
  private async feedEvents(context: MemberContext | null) {
    const since = addDays(today(), -60);
    return this.prisma.event.findMany({
      where: {
        AND: [
          this.visibleEvents(context),
          {
            OR: stillOn(since),
          },
        ],
      },
      include: HOST,
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
  }

  /** The public church calendar as an iCalendar feed. */
  async publicFeed(now = new Date()) {
    const events = await this.feedEvents(null);
    return buildCalendar(
      'Oasis of Life',
      events.map((event) => this.icsEvent(event, false)),
      now,
    );
  }

  /**
   * A member's personal feed: church events plus their departments', groups' and
   * fellowships' meetings. Other members' celebrations stay on the website.
   */
  async personalFeed(token: string, now = new Date()) {
    const context = await this.context({ calendarToken: token });
    if (!context) throw new NotFoundException('Calendar not found');
    const events = await this.feedEvents(context);
    const fellowships: IcsEvent[] = context.fellowships.map((fellowship) => ({
      uid: `fellowship-${fellowship.id}@oasis-of-life`,
      title: fellowship.name,
      date: weekdaysBetween(
        addDays(today(), -7),
        today(),
        fellowship.meetingDayOfWeek,
      )[0],
      time: fellowship.meetingStartTime,
      timezone: fellowship.timezone || TIMEZONE,
      durationMinutes: 90,
      description: 'Your house fellowship',
      location: fellowshipPlace(fellowship),
      url: this.link(`/portal/fellowships/${fellowship.id}`),
      rrule: 'FREQ=WEEKLY',
    }));
    const duties: IcsEvent[] = (
      await this.rosters.dutiesFor(
        context.memberId,
        addDays(today(), -31),
        addDays(today(), 120),
      )
    ).map((duty) => ({
      uid: `duty-${duty.team.id}-${duty.date}-${encodeURIComponent(duty.role)}@oasis-of-life`,
      title: `On the rota: ${duty.role} (${duty.team.name})`,
      date: duty.date,
      time: null,
      timezone: TIMEZONE,
      durationMinutes: 60,
      description: `Your ${duty.team.name} duty`,
      url: this.link(`/portal/${duty.team.kind}s/${duty.team.slug}`),
    }));
    return buildCalendar(
      'Oasis of Life · My calendar',
      [
        ...events.map((event) => this.icsEvent(event, true)),
        ...fellowships,
        ...duties,
      ],
      now,
    );
  }

  /** The member's private subscription token, created on first use. */
  async feedToken(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true, calendarToken: true },
    });
    if (!member) throw new ForbiddenException('A member profile is required');
    if (member.calendarToken) return { token: member.calendarToken };
    return this.resetFeed(userId);
  }

  /** A new private link; the old one stops working. */
  async resetFeed(userId: string) {
    const token = randomBytes(24).toString('base64url');
    const updated = await this.prisma.member.updateMany({
      where: { userId },
      data: { calendarToken: token },
    });
    if (!updated.count)
      throw new ForbiddenException('A member profile is required');
    return { token };
  }
}
