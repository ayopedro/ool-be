import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import {
  NotificationType,
  Prisma,
  type Notification,
} from '../generated/prisma/client';
import type { NotificationsQueryDto } from './notifications.dto';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

/**
 * From 6pm in the UK, tomorrow's date (YYYY-MM-DD): events without a start time are reminded
 * the evening before. Null earlier in the day.
 */
export function eveningBefore(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  if (Number(parts.hour) < 18) return null;
  const today = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
  );
  return new Date(today + 86_400_000).toISOString().slice(0, 10);
}

/** The notifications a person may see: private fellowship and group ones only while they belong. */
export function notificationVisibleTo(
  userId: string,
): Prisma.NotificationWhereInput {
  return {
    userId,
    AND: [
      {
        OR: [
          { fellowshipId: null },
          { fellowship: { memberships: { some: { member: { userId } } } } },
        ],
      },
      {
        OR: [
          { groupId: null },
          { group: { isPrivate: false } },
          { group: { members: { some: { member: { userId } } } } },
          { group: { leaderMember: { userId } } },
        ],
      },
    ],
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  private visibleTo(userId: string) {
    return notificationVisibleTo(userId);
  }

  private present(notification: Notification) {
    return {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      createdAt: notification.createdAt,
      readAt: notification.readAt,
      target: {
        kind: notification.targetKind,
        id: notification.targetId,
        ...(notification.fellowshipId
          ? { fellowshipId: notification.fellowshipId }
          : {}),
      },
    };
  }

  async list(userId: string, query: NotificationsQueryDto) {
    let cursor: { createdAt: Date; id: string } | undefined;
    if (query.cursor) {
      try {
        const parsed: unknown = JSON.parse(
          Buffer.from(query.cursor, 'base64url').toString('utf8'),
        );
        if (
          typeof parsed !== 'object' ||
          parsed === null ||
          !('id' in parsed) ||
          typeof parsed.id !== 'string' ||
          !('createdAt' in parsed) ||
          typeof parsed.createdAt !== 'string'
        )
          throw new Error('Invalid cursor');
        const createdAt = new Date(parsed.createdAt);
        if (Number.isNaN(createdAt.getTime()))
          throw new Error('Invalid cursor');
        cursor = { id: parsed.id, createdAt };
      } catch {
        throw new BadRequestException('Invalid cursor');
      }
    }
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const items = await this.prisma.notification.findMany({
      where: {
        AND: [
          this.visibleTo(userId),
          ...(query.status
            ? [{ readAt: query.status === 'unread' ? null : { not: null } }]
            : []),
          ...(cursor
            ? [
                {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                },
              ]
            : []),
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = items.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((item) => this.present(item)),
      nextCursor:
        items.length > limit
          ? Buffer.from(
              JSON.stringify({
                createdAt: last.createdAt.toISOString(),
                id: last.id,
              }),
            ).toString('base64url')
          : null,
    };
  }

  async markRead(userId: string, id: string) {
    const where: Prisma.NotificationWhereInput = {
      AND: [this.visibleTo(userId), { id }],
    };
    const existing = await this.prisma.notification.findFirst({ where });
    if (!existing) throw new NotFoundException('Notification not found');
    if (!existing.readAt) {
      const updated = await this.prisma.notification.updateMany({
        where: { AND: [where, { readAt: null }] },
        data: { readAt: new Date() },
      });
      if (!updated.count) {
        const current = await this.prisma.notification.findFirst({ where });
        if (!current) throw new NotFoundException('Notification not found');
        return this.present(current);
      }
    }
    const result = await this.prisma.notification.findFirst({ where });
    if (!result) throw new NotFoundException('Notification not found');
    return this.present(result);
  }

  async preferences(userId: string) {
    const [types, fellowships] = await Promise.all([
      this.prisma.notificationTypeMute.findMany({
        where: { userId },
        orderBy: { type: 'asc' },
      }),
      this.prisma.notificationFellowshipMute.findMany({
        where: {
          userId,
          fellowship: { memberships: { some: { member: { userId } } } },
        },
        orderBy: { fellowshipId: 'asc' },
      }),
    ]);
    return {
      mutedTypes: types.map((item) => item.type),
      mutedFellowshipIds: fellowships.map((item) => item.fellowshipId),
    };
  }

  async setTypeMute(userId: string, type: NotificationType, muted: boolean) {
    if (muted) {
      await this.prisma.notificationTypeMute.upsert({
        where: { userId_type: { userId, type } },
        create: { userId, type },
        update: {},
      });
    } else {
      await this.prisma.notificationTypeMute.deleteMany({
        where: { userId, type },
      });
    }
    return this.preferences(userId);
  }

  async setFellowshipMute(
    userId: string,
    fellowshipId: string,
    muted: boolean,
  ) {
    const membership = await this.prisma.fellowshipMembership.findFirst({
      where: { fellowshipId, member: { userId } },
      select: { memberId: true },
    });
    if (!membership)
      throw new ForbiddenException(
        'Approved fellowship membership is required',
      );
    if (muted) {
      await this.prisma.notificationFellowshipMute.upsert({
        where: { userId_fellowshipId: { userId, fellowshipId } },
        create: { userId, fellowshipId },
        update: {},
      });
    } else {
      await this.prisma.notificationFellowshipMute.deleteMany({
        where: { userId, fellowshipId },
      });
    }
    return this.preferences(userId);
  }

  async fellowshipPost(
    tx: Prisma.TransactionClient,
    post: {
      id: string;
      fellowshipId: string;
      authorId: string;
      parentId: string | null;
    },
  ) {
    const type = post.parentId
      ? NotificationType.FELLOWSHIP_REPLY
      : NotificationType.FELLOWSHIP_POST;
    const fellowship = await tx.fellowship.findUniqueOrThrow({
      where: { id: post.fellowshipId },
      select: { name: true },
    });
    const memberships = await tx.fellowshipMembership.findMany({
      where: {
        fellowshipId: post.fellowshipId,
        memberId: { not: post.authorId },
        member: {
          user: {
            isActive: true,
            isSuspended: false,
            emailVerified: true,
            notificationTypeMutes: { none: { type } },
            notificationFellowshipMutes: {
              none: { fellowshipId: post.fellowshipId },
            },
          },
        },
      },
      select: { member: { select: { userId: true } } },
    });
    await tx.notification.createMany({
      data: memberships.map(({ member }) => ({
        userId: member.userId,
        type,
        title: post.parentId ? 'New fellowship reply' : 'New fellowship post',
        body: fellowship.name,
        targetKind: 'FELLOWSHIP_POST',
        targetId: post.id,
        fellowshipId: post.fellowshipId,
      })),
      skipDuplicates: true,
    });
  }

  async reacted(target: {
    recipientUserId: string;
    actorMemberId: string;
    actorName: string;
    kind: 'MEMBER_POST' | 'FELLOWSHIP_POST' | 'TESTIMONY';
    id: string;
    fellowshipId?: string;
  }) {
    const type = NotificationType.REACTION;
    const column = {
      MEMBER_POST: 'memberPostId',
      FELLOWSHIP_POST: 'fellowshipPostId',
      TESTIMONY: 'testimonyId',
    }[target.kind];
    const noun = target.kind === 'TESTIMONY' ? 'testimony' : 'post';
    try {
      const recipient = await this.prisma.user.findFirst({
        where: {
          id: target.recipientUserId,
          isActive: true,
          isSuspended: false,
          emailVerified: true,
          notificationTypeMutes: { none: { type } },
          ...(target.fellowshipId
            ? {
                notificationFellowshipMutes: {
                  none: { fellowshipId: target.fellowshipId },
                },
              }
            : {}),
        },
        select: { id: true },
      });
      if (!recipient) return;
      const others = await this.prisma.feedReaction.count({
        where: { [column]: target.id, memberId: { not: target.actorMemberId } },
      });
      const body = `${target.actorName}${others ? ` and ${others} ${others === 1 ? 'other' : 'others'}` : ''} reacted to your ${noun}`;
      const data = {
        title: 'New reaction',
        body,
        targetKind: target.kind,
        fellowshipId: target.fellowshipId ?? null,
      };
      await this.prisma.notification.upsert({
        where: {
          userId_type_targetId: {
            userId: recipient.id,
            type,
            targetId: target.id,
          },
        },
        create: { userId: recipient.id, type, targetId: target.id, ...data },
        update: { ...data, readAt: null, createdAt: new Date() },
      });
    } catch (error) {
      this.logger.error(
        `Failed to send reaction notification: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Tells people they were mentioned in a post or comment. One notification per person and post,
   * refreshed by later mentions. Never throws: a failed notification must not undo the post.
   */
  async mentioned(target: {
    memberIds: string[];
    actorMemberId: string;
    actorName: string;
    kind: 'MEMBER_POST' | 'ANNOUNCEMENT' | 'RECOGNITION';
    id: string;
    preview: string;
    inComment: boolean;
  }) {
    const type = NotificationType.MENTION;
    const memberIds = target.memberIds.filter(
      (id) => id !== target.actorMemberId,
    );
    if (!memberIds.length) return;
    try {
      const recipients = await this.prisma.member.findMany({
        where: {
          id: { in: memberIds },
          user: {
            isActive: true,
            isSuspended: false,
            emailVerified: true,
            notificationTypeMutes: { none: { type } },
          },
        },
        select: { userId: true },
      });
      const preview =
        target.preview.length > 80
          ? `${target.preview.slice(0, 77)}…`
          : target.preview;
      const data = {
        title: 'You were mentioned',
        body: `${target.actorName} mentioned you in a ${target.inComment ? 'comment' : 'post'}: “${preview}”`,
        targetKind: target.kind,
        fellowshipId: null,
      };
      await Promise.all(
        recipients.map(({ userId }) =>
          this.prisma.notification.upsert({
            where: {
              userId_type_targetId: { userId, type, targetId: target.id },
            },
            create: { userId, type, targetId: target.id, ...data },
            update: { ...data, readAt: null, createdAt: new Date() },
          }),
        ),
      );
    } catch (error) {
      this.logger.error(
        `Failed to send mention notifications: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Tells a comment's author someone reacted to it. The notification points at the post the
   * comment is on, so it opens with its comments. Never throws.
   */
  async commentReacted(target: {
    recipientUserId: string;
    actorName: string;
    kind: 'MEMBER_POST' | 'RECOGNITION';
    id: string;
  }) {
    const type = NotificationType.REACTION;
    try {
      const recipient = await this.prisma.user.findFirst({
        where: {
          id: target.recipientUserId,
          isActive: true,
          isSuspended: false,
          emailVerified: true,
          notificationTypeMutes: { none: { type } },
        },
        select: { id: true },
      });
      if (!recipient) return;
      const data = {
        title: 'New reaction',
        body: `${target.actorName} reacted to your comment`,
        targetKind: target.kind,
        fellowshipId: null,
      };
      await this.prisma.notification.upsert({
        where: {
          userId_type_targetId: {
            userId: recipient.id,
            type,
            targetId: target.id,
          },
        },
        create: { userId: recipient.id, type, targetId: target.id, ...data },
        update: { ...data, readAt: null, createdAt: new Date() },
      });
    } catch (error) {
      this.logger.error(
        `Failed to send comment reaction notification: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Tells a post's author someone commented. Repeated comments update one notification per post. */
  async commented(target: {
    recipientUserId: string;
    actorMemberId: string;
    actorName: string;
    kind: 'MEMBER_POST';
    id: string;
    preview: string;
  }) {
    const type = NotificationType.COMMENT;
    try {
      const recipient = await this.prisma.user.findFirst({
        where: {
          id: target.recipientUserId,
          isActive: true,
          isSuspended: false,
          emailVerified: true,
          notificationTypeMutes: { none: { type } },
        },
        select: { id: true },
      });
      if (!recipient) return;
      const others = await this.prisma.feedComment.findMany({
        where: {
          memberPostId: target.id,
          memberId: { not: target.actorMemberId },
        },
        distinct: ['memberId'],
        select: { memberId: true },
      });
      const preview =
        target.preview.length > 80
          ? `${target.preview.slice(0, 77)}…`
          : target.preview;
      const actors = `${target.actorName}${others.length ? ` and ${others.length} ${others.length === 1 ? 'other' : 'others'}` : ''}`;
      const data = {
        title: 'New comment',
        body: `${actors} commented on your post: “${preview}”`,
        targetKind: target.kind,
        fellowshipId: null,
      };
      await this.prisma.notification.upsert({
        where: {
          userId_type_targetId: {
            userId: recipient.id,
            type,
            targetId: target.id,
          },
        },
        create: { userId: recipient.id, type, targetId: target.id, ...data },
        update: { ...data, readAt: null, createdAt: new Date() },
      });
    } catch (error) {
      this.logger.error(
        `Failed to send comment notification: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * A new department wall post tells the department's members. A reply tells the people already
   * in that thread (the post's author and earlier repliers), not the whole department.
   */
  async departmentPost(
    tx: Prisma.TransactionClient,
    post: {
      id: string;
      departmentId: string;
      authorId: string;
      parentId: string | null;
      content: string;
    },
  ) {
    const type = NotificationType.DEPARTMENT_POST;
    const department = await tx.department.findUniqueOrThrow({
      where: { id: post.departmentId },
      select: { name: true },
    });
    const eligible = {
      isActive: true,
      isSuspended: false,
      emailVerified: true,
      notificationTypeMutes: { none: { type } },
    };
    const recipients = post.parentId
      ? await tx.member.findMany({
          where: {
            id: { not: post.authorId },
            user: eligible,
            departmentPosts: {
              some: {
                OR: [{ id: post.parentId }, { parentId: post.parentId }],
              },
            },
          },
          select: { userId: true },
        })
      : (
          await tx.departmentMembership.findMany({
            where: {
              departmentId: post.departmentId,
              memberId: { not: post.authorId },
              member: { user: eligible },
            },
            select: { member: { select: { userId: true } } },
          })
        ).map(({ member }) => member);
    const preview =
      post.content.length > 80 ? `${post.content.slice(0, 77)}…` : post.content;
    const data = {
      title: post.parentId
        ? `New reply in ${department.name}`
        : `New post in ${department.name}`,
      body: preview,
      targetKind: 'DEPARTMENT_POST' as const,
      fellowshipId: null,
    };
    // One notification per department, refreshed by new activity, so a busy wall doesn't flood people.
    for (const { userId } of recipients) {
      await tx.notification.upsert({
        where: {
          userId_type_targetId: { userId, type, targetId: post.departmentId },
        },
        create: { userId, type, targetId: post.departmentId, ...data },
        update: { ...data, readAt: null, createdAt: new Date() },
      });
    }
  }

  /** Group wall activity, like department walls: one notification per group, refreshed by new posts. */
  async groupPost(
    tx: Prisma.TransactionClient,
    post: {
      id: string;
      groupId: string;
      authorId: string;
      parentId: string | null;
      content: string;
    },
  ) {
    const type = NotificationType.GROUP_POST;
    const group = await tx.group.findUniqueOrThrow({
      where: { id: post.groupId },
      select: { name: true },
    });
    const eligible = {
      isActive: true,
      isSuspended: false,
      emailVerified: true,
      notificationTypeMutes: { none: { type } },
    };
    const recipients = post.parentId
      ? await tx.member.findMany({
          where: {
            id: { not: post.authorId },
            user: eligible,
            groupPosts: {
              some: {
                OR: [{ id: post.parentId }, { parentId: post.parentId }],
              },
            },
            groups: { some: { groupId: post.groupId } },
          },
          select: { userId: true },
        })
      : (
          await tx.groupMember.findMany({
            where: {
              groupId: post.groupId,
              memberId: { not: post.authorId },
              member: { user: eligible },
            },
            select: { member: { select: { userId: true } } },
          })
        ).map(({ member }) => member);
    const preview =
      post.content.length > 80 ? `${post.content.slice(0, 77)}…` : post.content;
    const data = {
      title: post.parentId
        ? `New reply in ${group.name}`
        : `New post in ${group.name}`,
      body: preview,
      targetKind: 'GROUP' as const,
      fellowshipId: null,
      groupId: post.groupId,
    };
    for (const { userId } of recipients) {
      await tx.notification.upsert({
        where: {
          userId_type_targetId: { userId, type, targetId: post.groupId },
        },
        create: { userId, type, targetId: post.groupId, ...data },
        update: { ...data, readAt: null, createdAt: new Date() },
      });
    }
  }

  /**
   * Joining activity that concerns one person: a request approved or declined, being added, or
   * (for leaders) someone asking to join. One notification per group, fellowship or department.
   * Never throws: a failed notification must not undo the change that caused it.
   */
  async membership(target: {
    recipientUserId: string;
    title: string;
    body: string;
    kind: 'GROUP' | 'FELLOWSHIP' | 'DEPARTMENT';
    id: string;
  }) {
    const type = NotificationType.MEMBERSHIP;
    try {
      const recipient = await this.prisma.user.findFirst({
        where: {
          id: target.recipientUserId,
          isActive: true,
          isSuspended: false,
          emailVerified: true,
          notificationTypeMutes: { none: { type } },
        },
        select: { id: true },
      });
      if (!recipient) return;
      const data = {
        title: target.title,
        body: target.body,
        targetKind: target.kind,
        fellowshipId: target.kind === 'FELLOWSHIP' ? target.id : null,
        groupId: target.kind === 'GROUP' ? target.id : null,
      };
      await this.prisma.notification.upsert({
        where: {
          userId_type_targetId: {
            userId: recipient.id,
            type,
            targetId: target.id,
          },
        },
        create: { userId: recipient.id, type, targetId: target.id, ...data },
        update: { ...data, readAt: null, createdAt: new Date() },
      });
    } catch (error) {
      this.logger.error(
        `Failed to send membership notification: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async announcementPublished(
    tx: Prisma.TransactionClient,
    announcement: { id: string; title: string },
  ) {
    await this.broadcast(tx, NotificationType.ANNOUNCEMENT, {
      id: announcement.id,
      title: 'New announcement',
      body: announcement.title,
      targetKind: 'ANNOUNCEMENT',
    });
  }

  private async broadcast(
    tx: Prisma.TransactionClient,
    type: 'ANNOUNCEMENT' | 'EVENT_REMINDER',
    target: {
      id: string;
      title: string;
      body: string;
      targetKind: 'ANNOUNCEMENT' | 'EVENT';
    },
  ) {
    const members = await tx.member.findMany({
      where: {
        user: {
          isActive: true,
          isSuspended: false,
          emailVerified: true,
          notificationTypeMutes: { none: { type } },
        },
      },
      select: { userId: true },
    });
    const data = members.map(({ userId }) => ({
      userId,
      type,
      title: target.title,
      body: target.body,
      targetKind: target.targetKind,
      targetId: target.id,
    }));
    await tx.notification.createMany({ data, skipDuplicates: true });
    if (type === 'EVENT_REMINDER') {
      await tx.notification.updateMany({
        where: {
          userId: { in: members.map(({ userId }) => userId) },
          type,
          targetId: target.id,
        },
        data: {
          title: target.title,
          body: target.body,
          createdAt: new Date(),
          readAt: null,
        },
      });
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async sendDueEventReminders() {
    const now = new Date();
    const evening = eveningBefore(now);
    const events = await this.prisma.event.findMany({
      where: {
        // Timed events a day ahead; events without a time from 6pm the evening before.
        OR: [
          {
            startsAt: {
              gt: now,
              lte: new Date(now.getTime() + 24 * 60 * 60 * 1000),
            },
          },
          ...(evening ? [{ startsAt: null, date: evening }] : []),
        ],
        sendReminder: true,
        status: 'PUBLISHED',
        // Repeating events (like weekly services) would remind people every week.
        repeat: null,
        reminder: null,
      },
      select: { id: true },
    });
    for (const event of events) {
      try {
        await this.sendEventReminder(event.id);
      } catch (error) {
        this.logger.error(
          `Failed to deliver event reminder for ${event.id}`,
          error,
        );
      }
    }
  }

  async sendEventReminder(eventId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "events" WHERE "id" = ${eventId} FOR UPDATE`;
      const event = await tx.event.findUnique({ where: { id: eventId } });
      const now = Date.now();
      if (!event) return;
      const due = event.startsAt
        ? event.startsAt.getTime() > now &&
          event.startsAt.getTime() <= now + 24 * 60 * 60 * 1000
        : event.date === eveningBefore(new Date(now));
      if (!due) return;
      const claimed = await tx.eventReminder.createMany({
        data: [{ eventId }],
        skipDuplicates: true,
      });
      if (!claimed.count || !event.sendReminder || event.repeat) return;
      if (event.departmentId || event.groupId) {
        // A department's or group's own event: remind its members, not the whole church.
        const type = NotificationType.EVENT_REMINDER;
        const member = {
          user: {
            isActive: true,
            isSuspended: false,
            emailVerified: true,
            notificationTypeMutes: { none: { type } },
          },
        };
        const select = { member: { select: { userId: true } } };
        const members = event.departmentId
          ? await tx.departmentMembership.findMany({
              where: { departmentId: event.departmentId, member },
              select,
            })
          : await tx.groupMember.findMany({
              where: { groupId: event.groupId as string, member },
              select,
            });
        await tx.notification.createMany({
          data: members.map(({ member }) => ({
            userId: member.userId,
            type,
            title: 'Upcoming event',
            body: event.title,
            targetKind: 'EVENT' as const,
            targetId: event.id,
            groupId: event.groupId,
          })),
          skipDuplicates: true,
        });
        return;
      }
      await this.broadcast(tx, NotificationType.EVENT_REMINDER, {
        id: event.id,
        title: 'Upcoming event',
        body: event.title,
        targetKind: 'EVENT',
      });
    });
  }
}
