import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationType } from '../generated/prisma/client';
import type { SaveRosterDto } from './rosters.dto';

export type RosterAssignment = { date: string; role: string; memberId: string };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function assertMonth(month: string) {
  if (!MONTH.test(month))
    throw new BadRequestException('Use a month like 2026-12');
}

/** Every Sunday in a month (YYYY-MM): the usual serving days, suggested for a new rota. */
export function sundays(month: string) {
  const [year, value] = month.split('-').map(Number);
  const dates: string[] = [];
  for (let day = 1; day <= 31; day += 1) {
    const date = new Date(Date.UTC(year, value - 1, day));
    if (date.getUTCMonth() !== value - 1) break;
    if (date.getUTCDay() === 0) dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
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

/** Monthly duty rotas for departments: who serves in which role on which dates. */
@Injectable()
export class RostersService {
  private readonly logger = new Logger(RostersService.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async members(departmentId: string) {
    const department = await this.prisma.department.findFirst({
      where: { id: departmentId, archived: false },
      select: {
        name: true,
        memberships: {
          select: {
            member: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                userId: true,
              },
            },
          },
        },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    return {
      name: department.name,
      members: new Map(
        department.memberships.map(({ member }) => [member.id, member]),
      ),
    };
  }

  /** A month's rota, or a suggested empty one (last month's roles, this month's Sundays). */
  async get(departmentId: string, month: string) {
    assertMonth(month);
    const { members } = await this.members(departmentId);
    const roster = await this.prisma.departmentRoster.findUnique({
      where: { departmentId_month: { departmentId, month } },
    });
    if (!roster) {
      const previous = await this.prisma.departmentRoster.findFirst({
        where: { departmentId, month: { lt: month } },
        orderBy: { month: 'desc' },
        select: { roles: true },
      });
      return {
        month,
        exists: false,
        roles: previous?.roles ?? [],
        dates: sundays(month),
        notes: null,
        assignments: [],
        updatedAt: null,
      };
    }
    return {
      month,
      exists: true,
      roles: roster.roles,
      dates: roster.dates,
      notes: roster.notes,
      assignments: readAssignments(roster.assignments).map((item) => {
        const member = members.get(item.memberId);
        return {
          ...item,
          name: member
            ? `${member.firstName} ${member.lastName}`
            : 'Former member',
        };
      }),
      updatedAt: roster.updatedAt,
    };
  }

  async save(
    departmentId: string,
    month: string,
    dto: SaveRosterDto,
    userId: string,
  ) {
    assertMonth(month);
    const { name, members } = await this.members(departmentId);
    const roles = [...new Set(dto.roles)];
    const dates = [...new Set(dto.dates)].sort();
    if (dates.some((date) => !date.startsWith(`${month}-`)))
      throw new BadRequestException('Every date must be in this month');
    const seen = new Set<string>();
    const assignments: RosterAssignment[] = [];
    for (const item of dto.assignments) {
      if (!dates.includes(item.date) || !roles.includes(item.role))
        throw new BadRequestException(
          'Each duty must use one of the rota’s dates and roles',
        );
      if (!members.has(item.memberId))
        throw new BadRequestException(
          'Only members of the department can be on its rota',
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
    const data = {
      roles,
      dates,
      assignments,
      notes: dto.notes || null,
      updatedByUserId: userId,
    };
    await this.prisma.departmentRoster.upsert({
      where: { departmentId_month: { departmentId, month } },
      create: { departmentId, month, ...data },
      update: data,
    });
    if (dto.notify)
      await this.notify(departmentId, name, month, assignments, members);
    return this.get(departmentId, month);
  }

  async remove(departmentId: string, month: string) {
    assertMonth(month);
    await this.prisma.departmentRoster.deleteMany({
      where: { departmentId, month },
    });
  }

  /** Tells each person on the rota their duties. Never throws. */
  private async notify(
    departmentId: string,
    department: string,
    month: string,
    assignments: RosterAssignment[],
    members: Map<string, { userId: string }>,
  ) {
    const type = NotificationType.ROSTER;
    try {
      const duties = new Map<string, RosterAssignment[]>();
      for (const item of assignments) {
        const userId = members.get(item.memberId)?.userId;
        if (userId) duties.set(userId, [...(duties.get(userId) ?? []), item]);
      }
      if (!duties.size) return;
      const muted = await this.prisma.user.findMany({
        where: {
          id: { in: [...duties.keys()] },
          OR: [
            { isActive: false },
            { isSuspended: true },
            { notificationTypeMutes: { some: { type } } },
          ],
        },
        select: { id: true },
      });
      for (const { id } of muted) duties.delete(id);
      const userIds = [...duties.keys()];
      // One rota notice per department: a new one replaces the last.
      await this.prisma.notification.deleteMany({
        where: { type, targetId: departmentId, userId: { in: userIds } },
      });
      await this.prisma.notification.createMany({
        data: userIds.map((userId) => ({
          userId,
          type,
          title: `Your ${department} rota for ${monthName(month)}`,
          body: (duties.get(userId) ?? [])
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((item) => `${item.role} on ${shortDate(item.date)}`)
            .join(', '),
          targetKind: 'DEPARTMENT' as const,
          targetId: departmentId,
        })),
        skipDuplicates: true,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send rota notifications: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** A member's duties between two dates, for their calendar. */
  async dutiesFor(memberId: string, from: string, to: string) {
    const rosters = await this.prisma.departmentRoster.findMany({
      where: {
        month: { gte: from.slice(0, 7), lte: to.slice(0, 7) },
        department: {
          archived: false,
          memberships: { some: { memberId } },
        },
      },
      select: {
        assignments: true,
        department: { select: { id: true, name: true, slug: true } },
      },
    });
    return rosters.flatMap((roster) =>
      readAssignments(roster.assignments)
        .filter(
          (item) =>
            item.memberId === memberId && item.date >= from && item.date <= to,
        )
        .map((item) => ({ ...item, department: roster.department })),
    );
  }
}
