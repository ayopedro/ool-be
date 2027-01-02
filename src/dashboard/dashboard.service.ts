import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import {
  hasScope,
  type AuthenticatedUser,
  hasRole,
} from '../auth/authenticated-request';
import { MemberService } from '../members/member.service';
import { addDays, ukNow } from '../common/uk-time';
import { daysAgo, weeklyCounts } from './dashboard-buckets';
import { canManagePrivateGroups } from '../groups/group-visibility';
import { canSeePanel, visiblePanels } from './dashboard-panels';
import { triviaOverview } from './dashboard-trivia';

/** Left out of the overview's latest updates. */
const QUIET_ACTIONS = [
  'login',
  'login_failed',
  'code_failed',
  'page_view',
  'feed_reaction',
  'feed_reaction_remove',
  'comment_reaction',
  'comment_reaction_remove',
  'testimony_reaction',
  'testimony_reaction_remove',
  'prayer_pray',
  'prayer_unpray',
  'trivia_answer',
  'calendar_feed_reset',
];

const WEEKS = 8;
/** Days shown on the daily active members chart. */
const ACTIVE_DAYS = 30;

type Attention = { key: string; label: string; count: number; href: string };

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly members: MemberService,
  ) {}

  async admin(user: AuthenticatedUser, now = new Date()) {
    const sees = (panel: Parameters<typeof canSeePanel>[1]) =>
      canSeePanel(user, panel);
    const canSeeMembers = sees('members');
    const canSeeActivity = sees('activity');
    const since = daysAgo(now, WEEKS * 7);
    const week = daysAgo(now, 7);
    const today = now.toISOString().slice(0, 10);
    const fortnight = daysAgo(now, -14).toISOString().slice(0, 10);

    const [
      overview,
      lastSeen,
      posts,
      recognitions,
      testimonies,
      attention,
      events,
      celebrations,
      audit,
      announcements,
      engagement,
      trivia,
    ] = await Promise.all([
      canSeeMembers ? this.members.overview() : null,
      canSeeMembers ? this.lastSeen(now) : null,
      canSeeActivity
        ? this.prisma.memberPost.findMany({
            where: { createdAt: { gte: since } },
            select: { createdAt: true },
          })
        : [],
      canSeeActivity
        ? this.prisma.recognition.findMany({
            where: { createdAt: { gte: since }, hiddenForPrivateGroup: false },
            select: { createdAt: true },
          })
        : [],
      canSeeActivity
        ? this.prisma.testimony.findMany({
            where: { createdAt: { gte: since } },
            select: { createdAt: true },
          })
        : [],
      this.attention(user, week),
      sees('events')
        ? this.prisma.event.findMany({
            where: {
              status: 'PUBLISHED',
              date: { lte: fortnight },
              AND: [
                { OR: [{ date: { gte: today } }, { endDate: { gte: today } }] },
                { OR: [{ groupId: null }, { group: { isPrivate: false } }] },
              ],
            },
            orderBy: [{ date: 'asc' }, { startsAt: 'asc' }],
            take: 5,
            select: {
              id: true,
              title: true,
              date: true,
              startsAt: true,
              location: true,
              // A department's or group's own event: named so it isn't mistaken for a church one.
              department: { select: { name: true } },
              group: { select: { name: true } },
            },
          })
        : null,
      sees('celebrations') ? this.members.celebrations({ days: 7 }, now) : null,
      sees('audit')
        ? this.prisma.auditEvent.findMany({
            // Sign-ins have their own chart, and page visits, reactions and failed attempts
            // would drown out everything else; the full audit log has them.
            where: { action: { notIn: QUIET_ACTIONS } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 12,
            select: {
              id: true,
              action: true,
              userId: true,
              targetLabel: true,
              privateGroup: true,
              createdAt: true,
            },
          })
        : null,
      sees('announcements')
        ? this.prisma.announcement.findMany({
            where: { status: 'PUBLISHED' },
            orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
            take: 3,
            select: { id: true, title: true, publishedAt: true },
          })
        : null,
      canSeeMembers ? this.engagement(now) : null,
      sees('trivia') ? triviaOverview(this.prisma, now) : null,
    ]);

    const actors = audit?.length
      ? new Map(
          (
            await this.prisma.user.findMany({
              where: {
                id: { in: [...new Set(audit.map((event) => event.userId))] },
              },
              select: {
                id: true,
                email: true,
                member: { select: { firstName: true, lastName: true } },
              },
            })
          ).map((actor) => [
            actor.id,
            actor.member
              ? `${actor.member.firstName} ${actor.member.lastName}`
              : actor.email,
          ]),
        )
      : null;

    const postWeeks = weeklyCounts(
      posts.map((row) => row.createdAt),
      now,
      WEEKS,
    );
    const recognitionWeeks = weeklyCounts(
      recognitions.map((row) => row.createdAt),
      now,
      WEEKS,
    );
    const testimonyWeeks = weeklyCounts(
      testimonies.map((row) => row.createdAt),
      now,
      WEEKS,
    );

    return {
      /** The panels this admin can see. Data for the others is null. */
      panels: visiblePanels(user),
      members: overview && lastSeen ? { ...overview, lastSeen } : null,
      activity: !canSeeActivity
        ? null
        : postWeeks.map((weekRow, index) => ({
            weekStart: weekRow.weekStart,
            posts: weekRow.count,
            recognitions: recognitionWeeks[index].count,
            testimonies: testimonyWeeks[index].count,
          })),
      attention,
      upcomingEvents: events?.map(({ department, group, ...event }) => ({
        ...event,
        /** The department or group the event is for; null for church events. */
        team: department?.name ?? group?.name ?? null,
      })),
      celebrations,
      recentActivity:
        audit?.map((event) => ({
          id: event.id,
          action: event.action,
          actor: actors?.get(event.userId) ?? 'Someone',
          target:
            event.privateGroup && !canManagePrivateGroups(user)
              ? null
              : event.targetLabel,
          createdAt: event.createdAt,
        })) ?? null,
      announcements,
      engagement,
      trivia,
    };
  }

  /**
   * How many members use Oasis Connect: each day for the last month, today, this week and this
   * month, and how many joined each week.
   */
  private async engagement(now: Date) {
    const today = ukNow(now).date;
    const first = addDays(today, -(ACTIVE_DAYS - 1));
    const memberUser = { member: { isNot: null }, deletedAt: null } as const;
    const [days, signIns, members, joined] = await Promise.all([
      this.prisma.userActiveDay.findMany({
        where: { date: { gte: first }, user: memberUser },
        select: { userId: true, date: true },
      }),
      this.prisma.auditEvent.findMany({
        where: {
          action: 'login',
          createdAt: { gte: daysAgo(now, ACTIVE_DAYS + 1) },
        },
        select: { createdAt: true },
      }),
      this.prisma.user.count({ where: { ...memberUser, isActive: true } }),
      this.prisma.userActiveDay.groupBy({
        by: ['userId'],
        where: { user: memberUser },
        _min: { date: true },
      }),
    ]);
    const dates = Array.from({ length: ACTIVE_DAYS }, (_, index) =>
      addDays(first, index),
    );
    const byDay = new Map(dates.map((date) => [date, new Set<string>()]));
    for (const row of days) byDay.get(row.date)?.add(row.userId);
    const loginsByDay = new Map<string, number>();
    for (const row of signIns) {
      const date = ukNow(row.createdAt).date;
      loginsByDay.set(date, (loginsByDay.get(date) ?? 0) + 1);
    }
    const distinct = (since: string) =>
      new Set(days.filter((row) => row.date >= since).map((row) => row.userId))
        .size;
    const month = distinct(first);
    const monthStart = `${today.slice(0, 7)}-01`;
    const lastMonthStart = `${addDays(monthStart, -1).slice(0, 7)}-01`;
    // A member's first day in the app: when they started using Oasis Connect.
    const joinedDates = joined
      .map((row) => row._min.date)
      .filter((date): date is string => Boolean(date));
    return {
      members,
      activeToday: byDay.get(today)?.size ?? 0,
      activeWeek: distinct(addDays(today, -6)),
      activeMonth: month,
      daily: dates.map((date) => ({
        date,
        active: byDay.get(date)?.size ?? 0,
        signIns: loginsByDay.get(date) ?? 0,
      })),
      joined: weeklyCounts(
        joinedDates.map((date) => new Date(`${date}T12:00:00Z`)),
        now,
        WEEKS,
      ),
      joinedThisMonth: joinedDates.filter((date) => date >= monthStart).length,
      joinedLastMonth: joinedDates.filter(
        (date) => date >= lastMonthStart && date < monthStart,
      ).length,
    };
  }

  private async lastSeen(now: Date) {
    const base = { member: { isNot: null } } as const;
    const [week, month, quarter, older, never] = await Promise.all([
      this.prisma.user.count({
        where: { ...base, lastLogin: { gte: daysAgo(now, 7) } },
      }),
      this.prisma.user.count({
        where: {
          ...base,
          lastLogin: { gte: daysAgo(now, 30), lt: daysAgo(now, 7) },
        },
      }),
      this.prisma.user.count({
        where: {
          ...base,
          lastLogin: { gte: daysAgo(now, 90), lt: daysAgo(now, 30) },
        },
      }),
      this.prisma.user.count({
        where: { ...base, lastLogin: { lt: daysAgo(now, 90) } },
      }),
      this.prisma.user.count({ where: { ...base, lastLogin: null } }),
    ]);
    return { week, month, quarter, older, never };
  }

  private async attention(
    user: AuthenticatedUser,
    week: Date,
  ): Promise<Attention[]> {
    const can = (scope: string) => hasScope(user, scope);
    const isSuperAdmin = user.isSuperAdmin === true && hasRole(user, 'admin');
    const checks: Promise<Attention | null>[] = [
      can('testimonies:moderate')
        ? this.prisma.testimony
            .count({ where: { status: 'PENDING' } })
            .then((count) => ({
              key: 'testimonies',
              label: 'Testimonies to review',
              count,
              href: '/admin/testimonies',
            }))
        : Promise.resolve(null),
      can('helpbank:moderate')
        ? this.prisma.helpOffer
            .count({ where: { status: 'PENDING' } })
            .then((count) => ({
              key: 'help-offers',
              label: 'Help Bank offers to review',
              count,
              href: '/admin/help-bank',
            }))
        : Promise.resolve(null),
      can('helpbank:moderate')
        ? this.prisma.helpRequest
            .count({ where: { status: 'OPEN' } })
            .then((count) => ({
              key: 'help-requests',
              label: 'New requests for help',
              count,
              href: '/admin/help-bank',
            }))
        : Promise.resolve(null),
      can('counselling:read')
        ? this.prisma.counsellingRequest
            .count({ where: { createdAt: { gte: week } } })
            .then((count) => ({
              key: 'counselling',
              label: 'Counselling requests this week',
              count,
              href: '/portal/counselling',
            }))
        : Promise.resolve(null),
      can('feedback:read')
        ? this.prisma.feedback
            .count({ where: { createdAt: { gte: week } } })
            .then((count) => ({
              key: 'feedback',
              label: 'Private feedback this week',
              count,
              href: '/portal/feedback',
            }))
        : Promise.resolve(null),
      can('departments:manage-members')
        ? this.prisma.departmentJoinRequest
            .count({ where: { department: { archived: false } } })
            .then((count) => ({
              key: 'department-requests',
              label: 'Requests to join departments',
              count,
              href: '/admin/departments',
            }))
        : Promise.resolve(null),
      can('groups:members:write')
        ? this.prisma.groupJoinRequest
            .count({ where: { group: { archivedAt: null } } })
            .then((count) => ({
              key: 'group-requests',
              label: 'Requests to join groups',
              count,
              href: '/admin/groups',
            }))
        : Promise.resolve(null),
      can('fellowships:manage')
        ? this.prisma.fellowshipMembershipRequest.count().then((count) => ({
            key: 'fellowship-requests',
            label: 'Requests to join house fellowships',
            count,
            href: '/admin/fellowships',
          }))
        : Promise.resolve(null),
      isSuperAdmin
        ? this.prisma.prayerRequest
            // Only requests you haven't prayed for yet, like your "Open" list on the prayer wall.
            .count({
              where: {
                createdAt: { gte: week },
                prayers: { none: { userId: user.id } },
              },
            })
            .then((count) => ({
              key: 'prayer',
              label: 'Prayer requests to pray for',
              count,
              href: '/portal/prayer-wall',
            }))
        : Promise.resolve(null),
    ];
    return (await Promise.all(checks)).filter(
      (item): item is Attention => item !== null,
    );
  }
}
