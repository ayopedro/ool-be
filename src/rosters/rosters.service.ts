import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { NotificationType, Prisma } from '../generated/prisma/client';
import { MAX_ROTA_MONTHS, type SaveRosterDto } from './rosters.dto';
import { addDays, ukNow } from '../common/uk-time';
import { errorMessage } from '../common/errors';

export type RosterAssignment = { date: string; role: string; memberId: string };

/** The department, group or house fellowship a rota belongs to. */
export type RosterTeam = {
  kind: 'department' | 'group' | 'fellowship';
  id: string;
};

type TeamInfo = {
  kind: RosterTeam['kind'];
  id: string;
  name: string;
  slug: string;
};

/** Reminders for tomorrow's duties go out from this hour (UK time). */
const REMINDER_HOUR = 17;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function nextMonth(month: string) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value, 1));
  return date.toISOString().slice(0, 7);
}

/**
 * The months a rota covers: one month (YYYY-MM) or a span of up to six (YYYY-MM..YYYY-MM).
 * Rotas are still kept month by month; a span plans several at once.
 */
export function rotaMonths(span: string) {
  const [from, to = from, ...rest] = span.split('..');
  if (rest.length || !MONTH.test(from) || !MONTH.test(to))
    throw new BadRequestException(
      'Use a month like 2026-12, or a span like 2026-12..2027-02',
    );
  if (to < from)
    throw new BadRequestException('The span must end after it starts');
  const months = [from];
  while (months[months.length - 1] < to) {
    if (months.length === MAX_ROTA_MONTHS)
      throw new BadRequestException(
        `Plan up to ${MAX_ROTA_MONTHS} months at a time`,
      );
    months.push(nextMonth(months[months.length - 1]));
  }
  return months;
}

/** Every given weekday (0 is Sunday) in a month (YYYY-MM). */
export function weekdays(month: string, weekday: number) {
  const [year, value] = month.split('-').map(Number);
  const dates: string[] = [];
  for (let day = 1; day <= 31; day += 1) {
    const date = new Date(Date.UTC(year, value - 1, day));
    if (date.getUTCMonth() !== value - 1) break;
    if (date.getUTCDay() === weekday)
      dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

/** Every Sunday in a month (YYYY-MM): the usual serving days, suggested for a new rota. */
export function sundays(month: string) {
  return weekdays(month, 0);
}

/** The stored assignments, ignoring anything malformed. */
export function readAssignments(value: unknown): RosterAssignment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is RosterAssignment =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as RosterAssignment).date === 'string' &&
      typeof (item as RosterAssignment).role === 'string' &&
      typeof (item as RosterAssignment).memberId === 'string',
  );
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

function monthName(month: string) {
  return new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

/** "March", or "March to May" for a span. */
function spanName(months: string[]) {
  const first = monthName(months[0]);
  return months.length > 1
    ? `${first} to ${monthName(months[months.length - 1])}`
    : first;
}

function teamWhere(team: RosterTeam): Prisma.RosterWhereInput {
  return team.kind === 'department'
    ? { departmentId: team.id }
    : team.kind === 'group'
      ? { groupId: team.id }
      : { fellowshipId: team.id };
}

const TEAM_SELECT = {
  department: { select: { id: true, name: true, slug: true } },
  group: { select: { id: true, name: true, slug: true } },
  fellowship: { select: { id: true, name: true, slug: true } },
} as const;

type TeamRef = {
  department: { id: string; name: string; slug: string } | null;
  group: { id: string; name: string; slug: string | null } | null;
  fellowship: { id: string; name: string; slug: string } | null;
};

function teamOf(roster: TeamRef): TeamInfo {
  if (roster.department) return { kind: 'department', ...roster.department };
  if (roster.fellowship) return { kind: 'fellowship', ...roster.fellowship };
  const group = roster.group as NonNullable<TeamRef['group']>;
  return { kind: 'group', ...group, slug: group.slug ?? group.id };
}

/** Who takes their turn at a house fellowship: its host. */
const FELLOWSHIP_ROLES = ['Host'];

/**
 * Monthly duty rotas for departments, groups and house fellowships: who serves in which role on
 * which dates.
 */
@Injectable()
export class RostersService {
  private readonly logger = new Logger(RostersService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async members(team: RosterTeam) {
    const select = {
      member: {
        select: { id: true, firstName: true, lastName: true, userId: true },
      },
    };
    if (team.kind === 'fellowship') return this.fellowshipMembers(team.id);
    const found =
      team.kind === 'department'
        ? await this.prisma.department.findFirst({
            where: { id: team.id, archived: false },
            select: { name: true, memberships: { select } },
          })
        : await this.prisma.group
            .findFirst({
              where: { id: team.id, archivedAt: null },
              select: { name: true, allowRota: true, members: { select } },
            })
            .then((group) => {
              if (group && !group.allowRota)
                throw new ForbiddenException(
                  'Rotas are not enabled for this group',
                );
              return group
                ? { name: group.name, memberships: group.members }
                : null;
            });
    if (!found)
      throw new NotFoundException(
        team.kind === 'department' ? 'Department not found' : 'Group not found',
      );
    return {
      name: found.name,
      members: new Map(
        found.memberships.map(({ member }) => [member.id, member]),
      ),
    };
  }

  /** A house fellowship's members and its leader, who may not have joined as a member. */
  private async fellowshipMembers(id: string) {
    const select = {
      id: true,
      firstName: true,
      lastName: true,
      userId: true,
    };
    const found = await this.prisma.fellowship.findUnique({
      where: { id },
      select: {
        name: true,
        meetingDayOfWeek: true,
        leader: { select },
        memberships: { select: { member: { select } } },
      },
    });
    if (!found) throw new NotFoundException('Fellowship not found');
    const people = found.memberships.map(({ member }) => member);
    if (found.leader) people.push(found.leader);
    return {
      name: found.name,
      meetingDay: found.meetingDayOfWeek,
      members: new Map(people.map((member) => [member.id, member])),
    };
  }

  private where(
    team: RosterTeam,
    month: string,
  ): Prisma.RosterWhereUniqueInput {
    return team.kind === 'department'
      ? { departmentId_month: { departmentId: team.id, month } }
      : team.kind === 'group'
        ? { groupId_month: { groupId: team.id, month } }
        : { fellowshipId_month: { fellowshipId: team.id, month } };
  }

  /**
   * The rota for a month or a span of months. A month with no saved rota is suggested: the last
   * rota's roles and that month's Sundays (or a house fellowship's meeting days).
   */
  async get(team: RosterTeam, span: string) {
    const months = rotaMonths(span);
    const found = await this.members(team);
    const { members } = found;
    const saved = await this.prisma.roster.findMany({
      where: { ...teamWhere(team), month: { in: months } },
      orderBy: { month: 'asc' },
    });
    const byMonth = new Map(saved.map((roster) => [roster.month, roster]));
    // A house fellowship suggests a host on each of its meeting days.
    const meetingDay = 'meetingDay' in found ? found.meetingDay : undefined;
    const suggest = (month: string) =>
      meetingDay === undefined ? sundays(month) : weekdays(month, meetingDay);
    let roles = [...new Set(saved.flatMap((roster) => roster.roles))];
    if (!roles.length) {
      const previous = await this.prisma.roster.findFirst({
        where: { ...teamWhere(team), month: { lt: months[0] } },
        orderBy: { month: 'desc' },
        select: { roles: true },
      });
      roles =
        previous?.roles ?? (team.kind === 'fellowship' ? FELLOWSHIP_ROLES : []);
    }
    const updatedAt = saved.reduce<Date | null>(
      (latest, roster) =>
        !latest || roster.updatedAt > latest ? roster.updatedAt : latest,
      null,
    );
    return {
      month: span,
      exists: saved.length > 0,
      months: months.map((month) => ({ month, exists: byMonth.has(month) })),
      roles,
      dates: months.flatMap(
        (month) => byMonth.get(month)?.dates ?? suggest(month),
      ),
      notes: saved.find((roster) => roster.notes)?.notes ?? null,
      assignments: saved.flatMap((roster) =>
        readAssignments(roster.assignments).map((item) => {
          const member = members.get(item.memberId);
          return {
            ...item,
            name: member
              ? `${member.firstName} ${member.lastName}`
              : 'Former member',
          };
        }),
      ),
      updatedAt,
    };
  }

  /**
   * Saves the rota for a month or a span, one rota per month. A month in the span left with no
   * dates has its rota removed.
   */
  async save(
    team: RosterTeam,
    span: string,
    dto: SaveRosterDto,
    userId: string,
  ) {
    const months = rotaMonths(span);
    const { name, members } = await this.members(team);
    const roles = [...new Set(dto.roles)];
    const dates = [...new Set(dto.dates)].sort();
    if (dates.some((date) => !months.includes(date.slice(0, 7))))
      throw new BadRequestException(
        months.length > 1
          ? 'Every date must be in the months being planned'
          : 'Every date must be in this month',
      );
    const seen = new Set<string>();
    const assignments: RosterAssignment[] = [];
    for (const item of dto.assignments) {
      if (!dates.includes(item.date) || !roles.includes(item.role))
        throw new BadRequestException(
          'Each duty must use one of the rota’s dates and roles',
        );
      if (!members.has(item.memberId))
        throw new BadRequestException(
          `Only members of the ${team.kind === 'fellowship' ? 'house fellowship' : team.kind} can be on its rota`,
        );
      const key = `${item.date}|${item.role}`;
      if (seen.has(key))
        throw new BadRequestException(
          'Give each role one person per date. Add the role twice if it needs more.',
        );
      seen.add(key);
      assignments.push({
        date: item.date,
        role: item.role,
        memberId: item.memberId,
      });
    }
    const owner =
      team.kind === 'department'
        ? { departmentId: team.id }
        : team.kind === 'group'
          ? { groupId: team.id }
          : { fellowshipId: team.id };
    const inMonth = (month: string) => (date: string) =>
      date.slice(0, 7) === month;
    const empty = months.filter((month) => !dates.some(inMonth(month)));
    await this.prisma.$transaction([
      ...months
        .filter((month) => dates.some(inMonth(month)))
        .map((month) => {
          const data = {
            roles,
            dates: dates.filter(inMonth(month)),
            assignments: assignments.filter((item) =>
              inMonth(month)(item.date),
            ),
            notes: dto.notes || null,
            updatedByUserId: userId,
          };
          return this.prisma.roster.upsert({
            where: this.where(team, month),
            create: { ...owner, month, ...data },
            update: data,
          });
        }),
      ...(empty.length
        ? [
            this.prisma.roster.deleteMany({
              where: { ...teamWhere(team), month: { in: empty } },
            }),
          ]
        : []),
    ]);
    if (dto.notify) {
      const duties = new Map<string, RosterAssignment[]>();
      for (const item of assignments) {
        const userId = members.get(item.memberId)?.userId;
        if (userId) duties.set(userId, [...(duties.get(userId) ?? []), item]);
      }
      await this.notify(team, duties, (items) => ({
        title: `Your ${name} rota for ${spanName(months)}`,
        body: items
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((item) => `${item.role} on ${shortDate(item.date)}`)
          .join(', '),
      }));
    }
    return this.get(team, span);
  }

  /** Deletes the rota for a month, or every month in a span. */
  async remove(team: RosterTeam, span: string) {
    const months = rotaMonths(span);
    await this.prisma.roster.deleteMany({
      where: { ...teamWhere(team), month: { in: months } },
    });
  }

  /**
   * Sends each person their duties. One rota notice per team: a new one replaces the last.
   * Never throws.
   */
  private async notify(
    team: RosterTeam,
    duties: Map<string, RosterAssignment[]>,
    message: (items: RosterAssignment[]) => { title: string; body: string },
  ) {
    const type = NotificationType.ROSTER;
    try {
      if (!duties.size) return;
      const muted = await this.prisma.user.findMany({
        where: {
          id: { in: [...duties.keys()] },
          OR: [
            { isActive: false },
            { isSuspended: true },
            { notificationsPaused: true },
            { notificationTypeMutes: { some: { type } } },
          ],
        },
        select: { id: true },
      });
      for (const { id } of muted) duties.delete(id);
      const userIds = [...duties.keys()];
      if (!userIds.length) return;
      await this.prisma.notification.deleteMany({
        where: { type, targetId: team.id, userId: { in: userIds } },
      });
      await this.prisma.notification.createMany({
        data: userIds.map((userId) => ({
          userId,
          type,
          ...message(duties.get(userId) ?? []),
          targetKind:
            team.kind === 'department'
              ? ('DEPARTMENT' as const)
              : team.kind === 'group'
                ? ('GROUP' as const)
                : ('FELLOWSHIP' as const),
          targetId: team.id,
          groupId: team.kind === 'group' ? team.id : null,
        })),
        skipDuplicates: true,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send rota notifications: ${errorMessage(error)}`,
      );
    }
  }

  /**
   * From 5pm UK time, reminds everyone on a rota tomorrow. Each rota's date is claimed once,
   * so a restart or a second instance never sends the same reminder twice.
   */
  @Cron(CronExpression.EVERY_30_MINUTES)
  async sendDueReminders(now = new Date()) {
    const uk = ukNow(now);
    if (uk.hour < REMINDER_HOUR) return;
    const tomorrow = addDays(uk.date, 1);
    const rosters = await this.prisma.roster.findMany({
      where: {
        month: tomorrow.slice(0, 7),
        dates: { has: tomorrow },
        NOT: { remindedDates: { has: tomorrow } },
        OR: [
          { department: { archived: false } },
          { group: { archivedAt: null } },
          { fellowshipId: { not: null } },
        ],
      },
      select: { id: true, assignments: true, ...TEAM_SELECT },
    });
    for (const roster of rosters) {
      try {
        const claimed = await this.prisma.roster.updateMany({
          where: { id: roster.id, NOT: { remindedDates: { has: tomorrow } } },
          data: { remindedDates: { push: tomorrow } },
        });
        if (!claimed.count) continue;
        const team = teamOf(roster);
        const items = readAssignments(roster.assignments).filter(
          (item) => item.date === tomorrow,
        );
        if (!items.length) continue;
        const people = await this.prisma.member.findMany({
          where: { id: { in: items.map((item) => item.memberId) } },
          select: { id: true, userId: true },
        });
        const userOf = new Map(
          people.map((person) => [person.id, person.userId]),
        );
        const duties = new Map<string, RosterAssignment[]>();
        for (const item of items) {
          const userId = userOf.get(item.memberId);
          if (userId) duties.set(userId, [...(duties.get(userId) ?? []), item]);
        }
        await this.notify(team, duties, (mine) => ({
          title:
            team.kind === 'fellowship'
              ? `You’re on the ${team.name} house fellowship rota tomorrow`
              : `You’re on the ${team.name} rota tomorrow`,
          body: `${mine.map((item) => item.role).join(' and ')} on ${shortDate(tomorrow)}`,
        }));
      } catch (error) {
        this.logger.error(
          `Failed to send rota reminders for ${roster.id}: ${errorMessage(error)}`,
        );
      }
    }
  }

  /** A member's duties between two dates, for their calendar. */
  async dutiesFor(memberId: string, from: string, to: string) {
    const rosters = await this.prisma.roster.findMany({
      where: {
        month: { gte: from.slice(0, 7), lte: to.slice(0, 7) },
        OR: [
          {
            department: {
              archived: false,
              memberships: { some: { memberId } },
            },
          },
          { group: { archivedAt: null, members: { some: { memberId } } } },
          {
            fellowship: {
              OR: [
                { memberships: { some: { memberId } } },
                { leaderMemberId: memberId },
              ],
            },
          },
        ],
      },
      select: { assignments: true, ...TEAM_SELECT },
    });
    return rosters.flatMap((roster) =>
      readAssignments(roster.assignments)
        .filter(
          (item) =>
            item.memberId === memberId && item.date >= from && item.date <= to,
        )
        .map((item) => ({ ...item, team: teamOf(roster) })),
    );
  }

  /** Everyone's duties on one team's rotas between two dates, for its calendar. */
  async teamDuties(team: RosterTeam, from: string, to: string) {
    if (team.kind === 'group') {
      const group = await this.prisma.group.findFirst({
        where: { id: team.id, archivedAt: null },
        select: { allowRota: true },
      });
      if (!group) throw new NotFoundException('Group not found');
      if (!group.allowRota) return [];
    }
    const [rosters, { members }] = await Promise.all([
      this.prisma.roster.findMany({
        where: {
          ...teamWhere(team),
          month: { gte: from.slice(0, 7), lte: to.slice(0, 7) },
        },
        select: { assignments: true },
      }),
      this.members(team),
    ]);
    return rosters.flatMap((roster) =>
      readAssignments(roster.assignments)
        .filter((item) => item.date >= from && item.date <= to)
        .map((item) => {
          const member = members.get(item.memberId);
          return {
            ...item,
            name: member
              ? `${member.firstName} ${member.lastName.charAt(0)}.`
              : 'Former member',
          };
        }),
    );
  }
}
