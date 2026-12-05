import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  NotificationType,
  Prisma,
  ReportOutcome,
  ReportTargetKind,
} from '../generated/prisma/client';
import {
  hasScope,
  type AuthenticatedUser,
} from '../auth/authenticated-request';
import { PrismaService } from '../database/prisma.service';
import { MemberService } from '../members/member.service';
import type {
  CreateReportDto,
  ReportQueryDto,
  ResolveReportDto,
} from './safety.dto';

export const REPORTS_SCOPE = 'reports:manage';
const SUSPEND_SCOPE = 'member:suspend';
const PAGE_SIZE = 20;
const SNAPSHOT_LIMIT = 2000;

type Target = { memberId: string; text: string; context: string };

const fullName = (member: { firstName: string; lastName: string }) =>
  `${member.firstName} ${member.lastName}`.trim();

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
} as const;

/**
 * Reporting posts, comments and people to the admins, and members blocking
 * one another. App stores require both for anything members write.
 */
@Injectable()
export class SafetyService {
  private readonly logger = new Logger(SafetyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly members: MemberService,
  ) {}

  async report(userId: string, dto: CreateReportDto) {
    const reporter = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!reporter) throw new NotFoundException('Member profile not found');
    const target = await this.describe(dto.kind, dto.id);
    if (!target) throw new NotFoundException('That is no longer here');
    if (target.memberId === reporter.id)
      throw new BadRequestException('You can’t report yourself.');

    try {
      const created = await this.prisma.contentReport.create({
        data: {
          reporterUserId: userId,
          targetKind: dto.kind,
          targetId: dto.id,
          reportedMemberId: target.memberId,
          reason: dto.reason,
          note: dto.note ?? null,
          snapshot: target.text.slice(0, SNAPSHOT_LIMIT),
          context: target.context,
        },
        select: { id: true },
      });
      await this.notifyReviewers(created.id, target.context);
      return { id: created.id, alreadyReported: false };
    } catch (error) {
      // Reporting the same thing twice is fine: the first report stands.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        return { id: null, alreadyReported: true };
      throw error;
    }
  }

  /** What was reported, who it's about and where it was. */
  private async describe(
    kind: ReportTargetKind,
    id: string,
  ): Promise<Target | null> {
    switch (kind) {
      case 'MEMBER_POST': {
        const post = await this.prisma.memberPost.findUnique({
          where: { id },
          select: { content: true, authorId: true },
        });
        return post
          ? {
              memberId: post.authorId,
              text: post.content,
              context: 'Community post',
            }
          : null;
      }
      case 'FEED_COMMENT': {
        const comment = await this.prisma.feedComment.findUnique({
          where: { id },
          select: { body: true, memberId: true },
        });
        return comment
          ? {
              memberId: comment.memberId,
              text: comment.body,
              context: 'Comment on the community feed',
            }
          : null;
      }
      case 'FELLOWSHIP_POST': {
        const post = await this.prisma.fellowshipPost.findUnique({
          where: { id },
          select: {
            content: true,
            authorId: true,
            parentId: true,
            fellowship: { select: { name: true } },
          },
        });
        return post
          ? {
              memberId: post.authorId,
              text: post.content,
              context: `${post.parentId ? 'Reply on the' : 'Post on the'} ${post.fellowship.name} fellowship wall`,
            }
          : null;
      }
      case 'GROUP_POST': {
        const post = await this.prisma.groupPost.findUnique({
          where: { id },
          select: {
            content: true,
            authorId: true,
            parentId: true,
            group: { select: { name: true } },
          },
        });
        return post
          ? {
              memberId: post.authorId,
              text: post.content,
              context: `${post.parentId ? 'Reply on the' : 'Post on the'} ${post.group.name} group wall`,
            }
          : null;
      }
      case 'DEPARTMENT_POST': {
        const post = await this.prisma.departmentPost.findUnique({
          where: { id },
          select: {
            content: true,
            authorId: true,
            parentId: true,
            department: { select: { name: true } },
          },
        });
        return post
          ? {
              memberId: post.authorId,
              text: post.content,
              context: `${post.parentId ? 'Reply on the' : 'Post on the'} ${post.department.name} department wall`,
            }
          : null;
      }
      case 'MEMBER': {
        const member = await this.prisma.member.findUnique({
          where: { id },
          select: { firstName: true, lastName: true },
        });
        return member
          ? {
              memberId: id,
              text: `The profile of ${fullName(member)}`,
              context: 'A person',
            }
          : null;
      }
    }
  }

  /** Tells everyone who reviews reports. Never throws. */
  private async notifyReviewers(reportId: string, context: string) {
    const type = NotificationType.REPORT;
    try {
      const reviewers = await this.prisma.user.findMany({
        where: {
          isActive: true,
          isSuspended: false,
          roles: { some: { name: 'admin' } },
          notificationTypeMutes: { none: { type } },
          OR: [
            { isSuperAdmin: true },
            {
              permissionProfiles: {
                some: { scopes: { some: { name: REPORTS_SCOPE } } },
              },
            },
            { roles: { some: { scopes: { some: { name: REPORTS_SCOPE } } } } },
          ],
        },
        select: { id: true },
      });
      if (!reviewers.length) return;
      await this.prisma.notification.createMany({
        data: reviewers.map(({ id }) => ({
          userId: id,
          type,
          title: 'Something was reported',
          body: `${context}. Please review it.`,
          targetKind: 'REPORT' as const,
          targetId: reportId,
        })),
        skipDuplicates: true,
      });
    } catch (error) {
      this.logger.error(
        `Failed to notify report reviewers: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async list(query: ReportQueryDto) {
    const status = query.status ?? 'OPEN';
    const page = query.page ?? 1;
    const where = { status };
    const [total, open, rows] = await Promise.all([
      this.prisma.contentReport.count({ where }),
      this.prisma.contentReport.count({ where: { status: 'OPEN' } }),
      this.prisma.contentReport.findMany({
        where,
        // The queue oldest first; the history newest first.
        orderBy:
          status === 'OPEN'
            ? [{ createdAt: 'asc' }, { id: 'asc' }]
            : [{ resolvedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: {
          reporter: {
            select: { email: true, member: { select: personSelect } },
          },
          reportedMember: {
            select: {
              ...personSelect,
              user: {
                select: {
                  isSuspended: true,
                  deletedAt: true,
                  roles: { select: { name: true } },
                },
              },
            },
          },
          resolvedBy: { select: { member: { select: personSelect } } },
        },
      }),
    ]);
    const counts = rows.length
      ? await this.prisma.contentReport.groupBy({
          by: ['targetKind', 'targetId'],
          where: {
            OR: rows.map((row) => ({
              targetKind: row.targetKind,
              targetId: row.targetId,
            })),
          },
          _count: { _all: true },
        })
      : [];
    const reportsFor = (kind: ReportTargetKind, id: string) =>
      counts.find((item) => item.targetKind === kind && item.targetId === id)
        ?._count._all ?? 1;
    const stillThere = await this.existing(rows);

    return {
      data: rows.map((row) => ({
        id: row.id,
        kind: row.targetKind,
        targetId: row.targetId,
        reason: row.reason,
        note: row.note,
        snapshot: row.snapshot,
        context: row.context,
        status: row.status,
        outcome: row.outcome,
        resolutionNote: row.resolutionNote,
        createdAt: row.createdAt,
        resolvedAt: row.resolvedAt,
        /** How many people have reported the same thing. */
        reportCount: reportsFor(row.targetKind, row.targetId),
        /** False once the post or comment has been deleted. */
        contentExists:
          row.targetKind === 'MEMBER' ||
          stillThere.has(`${row.targetKind}:${row.targetId}`),
        reporter: row.reporter.member
          ? {
              memberId: row.reporter.member.id,
              displayName: fullName(row.reporter.member),
            }
          : { memberId: null, displayName: row.reporter.email },
        reported: row.reportedMember
          ? {
              memberId: row.reportedMember.id,
              displayName: fullName(row.reportedMember),
              photoUrl: row.reportedMember.photoUrl,
              suspended: row.reportedMember.user.isSuspended,
              deleted: Boolean(row.reportedMember.user.deletedAt),
              admin: row.reportedMember.user.roles.some(
                (role) => role.name === 'admin',
              ),
            }
          : null,
        resolvedBy: row.resolvedBy?.member
          ? { displayName: fullName(row.resolvedBy.member) }
          : null,
      })),
      page,
      total,
      open,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    };
  }

  /** Which reported posts and comments haven't been deleted. */
  private async existing(
    rows: { targetKind: ReportTargetKind; targetId: string }[],
  ) {
    const ids = (kind: ReportTargetKind) =>
      rows.filter((row) => row.targetKind === kind).map((row) => row.targetId);
    const found = await Promise.all([
      this.prisma.memberPost
        .findMany({
          where: { id: { in: ids('MEMBER_POST') } },
          select: { id: true },
        })
        .then((items) => items.map(({ id }) => `MEMBER_POST:${id}`)),
      this.prisma.feedComment
        .findMany({
          where: { id: { in: ids('FEED_COMMENT') } },
          select: { id: true },
        })
        .then((items) => items.map(({ id }) => `FEED_COMMENT:${id}`)),
      this.prisma.fellowshipPost
        .findMany({
          where: { id: { in: ids('FELLOWSHIP_POST') } },
          select: { id: true },
        })
        .then((items) => items.map(({ id }) => `FELLOWSHIP_POST:${id}`)),
      this.prisma.groupPost
        .findMany({
          where: { id: { in: ids('GROUP_POST') } },
          select: { id: true },
        })
        .then((items) => items.map(({ id }) => `GROUP_POST:${id}`)),
      this.prisma.departmentPost
        .findMany({
          where: { id: { in: ids('DEPARTMENT_POST') } },
          select: { id: true },
        })
        .then((items) => items.map(({ id }) => `DEPARTMENT_POST:${id}`)),
    ]);
    return new Set(found.flat());
  }

  /**
   * Closes a report, and every other open report of the same thing, after
   * optionally removing the content and suspending the person. Returns a
   * label for the audit log.
   */
  async resolve(actor: AuthenticatedUser, id: string, dto: ResolveReportDto) {
    const report = await this.prisma.contentReport.findUnique({
      where: { id },
      include: {
        reportedMember: { select: { firstName: true, lastName: true } },
      },
    });
    if (!report) throw new NotFoundException('Report not found');
    if (report.status === 'RESOLVED')
      throw new ConflictException('This report has already been dealt with');

    const remove = Boolean(dto.removeContent) && report.targetKind !== 'MEMBER';
    const suspend = Boolean(dto.suspend);
    if (suspend && !hasScope(actor, SUSPEND_SCOPE))
      throw new ForbiddenException(
        'Suspending someone needs the Suspend members permission',
      );
    if (suspend && !report.reportedMemberId)
      throw new BadRequestException('There is no one to suspend');

    if (suspend)
      await this.members.setSuspension(report.reportedMemberId!, true);
    if (remove) await this.removeContent(report.targetKind, report.targetId);

    const outcome: ReportOutcome =
      remove && suspend
        ? 'REMOVED_AND_SUSPENDED'
        : remove
          ? 'REMOVED'
          : suspend
            ? 'SUSPENDED'
            : 'DISMISSED';
    const now = new Date();
    const same = await this.prisma.contentReport.findMany({
      where: {
        status: 'OPEN',
        targetKind: report.targetKind,
        targetId: report.targetId,
      },
      select: { id: true },
    });
    const ids = same.map((item) => item.id);
    await this.prisma.$transaction([
      this.prisma.contentReport.updateMany({
        where: { id: { in: ids } },
        data: {
          status: 'RESOLVED',
          outcome,
          resolutionNote: dto.note ?? null,
          resolvedById: actor.id,
          resolvedAt: now,
        },
      }),
      // Others reviewing don't need the reminder any more.
      this.prisma.notification.updateMany({
        where: { type: 'REPORT', targetId: { in: ids }, readAt: null },
        data: { readAt: now },
      }),
    ]);

    const who = report.reportedMember
      ? fullName(report.reportedMember)
      : 'a former member';
    return {
      label: `report about ${who} (${outcome.toLowerCase().replaceAll('_', ' ')})`,
      result: { id, outcome, resolved: ids.length },
    };
  }

  private async removeContent(kind: ReportTargetKind, id: string) {
    const where = { id };
    if (kind === 'MEMBER_POST')
      await this.prisma.memberPost.deleteMany({ where });
    if (kind === 'FEED_COMMENT')
      await this.prisma.feedComment.deleteMany({ where });
    if (kind === 'FELLOWSHIP_POST')
      await this.prisma.fellowshipPost.deleteMany({ where });
    if (kind === 'GROUP_POST')
      await this.prisma.groupPost.deleteMany({ where });
    if (kind === 'DEPARTMENT_POST')
      await this.prisma.departmentPost.deleteMany({ where });
  }

  async blocked(userId: string) {
    const rows = await this.prisma.memberBlock.findMany({
      where: { blockerUserId: userId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, blocked: { select: personSelect } },
    });
    return rows.map(({ blocked, createdAt }) => ({
      memberId: blocked.id,
      displayName: fullName(blocked),
      photoUrl: blocked.photoUrl,
      blockedAt: createdAt,
    }));
  }

  async block(userId: string, memberId: string) {
    const member = await this.prisma.member.findUnique({
      where: { id: memberId },
      select: { userId: true, firstName: true, lastName: true },
    });
    if (!member) throw new NotFoundException('Member not found');
    if (member.userId === userId)
      throw new BadRequestException('You can’t block yourself.');
    await this.prisma.memberBlock.upsert({
      where: {
        blockerUserId_blockedMemberId: {
          blockerUserId: userId,
          blockedMemberId: memberId,
        },
      },
      create: { blockerUserId: userId, blockedMemberId: memberId },
      update: {},
    });
    return { memberId, blocked: true };
  }

  async unblock(userId: string, memberId: string) {
    await this.prisma.memberBlock.deleteMany({
      where: { blockerUserId: userId, blockedMemberId: memberId },
    });
    return { memberId, blocked: false };
  }
}
