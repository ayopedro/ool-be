import {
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
import {
  afterTimeCursor,
  cursorResult,
  decodeTimeCursor,
  DEFAULT_PAGE_SIZE,
  encodeTimeCursor,
} from '../common/pagination';
import { notifiable } from '../auth/active-user';

/** Text cut to `max` characters, with an ellipsis if it was longer. */
function shorten(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 3)}…` : text;
}

/** "Grace", "Grace and 1 other" or "Grace and 3 others". */
function andOthers(name: string, others: number) {
  return others
    ? `${name} and ${others} ${others === 1 ? 'other' : 'others'}`
    : name;
}
import { errorMessage } from '../common/errors';
import { postPreview } from '../walls/post-images';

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

  /** The recipient, if they're active and haven't muted this type. */
  private recipient(
    userId: string,
    type: NotificationType,
    where: Prisma.UserWhereInput = {},
  ) {
    return this.prisma.user.findFirst({
      where: { id: userId, ...notifiable(type), ...where },
      select: { id: true },
    });
  }

  /**
   * One notification per person, type and target: created, or brought back to the top and
   * marked unread when it happens again.
   */
  private refresh(
    userId: string,
    type: NotificationType,
    targetId: string,
    data: Omit<
      Prisma.NotificationUncheckedCreateInput,
      'userId' | 'type' | 'targetId'
    >,
  ) {
    return this.prisma.notification.upsert({
      where: { userId_type_targetId: { userId, type, targetId } },
      create: { userId, type, targetId, ...data },
      update: { ...data, readAt: null, createdAt: new Date() },
    });
  }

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
    const cursor = query.cursor ? decodeTimeCursor(query.cursor) : undefined;
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const items = await this.prisma.notification.findMany({
      where: {
        AND: [
          this.visibleTo(userId),
          ...(query.status
            ? [{ readAt: query.status === 'unread' ? null : { not: null } }]
            : []),
          ...(cursor ? [afterTimeCursor(cursor, 'older')] : []),
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = cursorResult(items, limit, encodeTimeCursor);
    return { ...page, items: page.items.map((item) => this.present(item)) };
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
    const [user, types, fellowships] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { notificationsPaused: true },
      }),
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
      notificationsOn: !user?.notificationsPaused,
      mutedTypes: types.map((item) => item.type),
      mutedFellowshipIds: fellowships.map((item) => item.fellowshipId),
    };
  }

  /** Turns every notification off or on, keeping the choices by type and fellowship. */
  async setNotificationsOn(userId: string, on: boolean) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { notificationsPaused: !on },
    });
    return this.preferences(userId);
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
            ...notifiable(type),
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
      const recipient = await this.recipient(
        target.recipientUserId,
        type,
        target.fellowshipId
          ? {
              notificationFellowshipMutes: {
                none: { fellowshipId: target.fellowshipId },
              },
            }
          : {},
      );
      if (!recipient) return;
      const others = await this.prisma.feedReaction.count({
        where: { [column]: target.id, memberId: { not: target.actorMemberId } },
      });
      const body = `${andOthers(target.actorName, others)} reacted to your ${noun}`;
      const data = {
        title: 'New reaction',
        body,
        targetKind: target.kind,
        fellowshipId: target.fellowshipId ?? null,
      };
      await this.refresh(recipient.id, type, target.id, data);
    } catch (error) {
      this.logger.error(
        `Failed to send reaction notification: ${errorMessage(error)}`,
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
            ...notifiable(type),
          },
        },
        select: { userId: true },
      });
      const preview = shorten(target.preview, 80);
      const data = {
        title: 'You were mentioned',
        body: `${target.actorName} mentioned you in a ${target.inComment ? 'comment' : 'post'}: “${preview}”`,
        targetKind: target.kind,
        fellowshipId: null,
      };
      await Promise.all(
        recipients.map(({ userId }) =>
          this.refresh(userId, type, target.id, data),
        ),
      );
    } catch (error) {
      this.logger.error(
        `Failed to send mention notifications: ${errorMessage(error)}`,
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
      const recipient = await this.recipient(target.recipientUserId, type);
      if (!recipient) return;
      const data = {
        title: 'New reaction',
        body: `${target.actorName} reacted to your comment`,
        targetKind: target.kind,
        fellowshipId: null,
      };
      await this.refresh(recipient.id, type, target.id, data);
    } catch (error) {
      this.logger.error(
        `Failed to send comment reaction notification: ${errorMessage(error)}`,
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
      const recipient = await this.recipient(target.recipientUserId, type);
      if (!recipient) return;
      const others = await this.prisma.feedComment.findMany({
        where: {
          memberPostId: target.id,
          memberId: { not: target.actorMemberId },
        },
        distinct: ['memberId'],
        select: { memberId: true },
      });
      const preview = shorten(target.preview, 80);
      const actors = andOthers(target.actorName, others.length);
      const data = {
        title: 'New comment',
        body: `${actors} commented on your post: “${preview}”`,
        targetKind: target.kind,
        fellowshipId: null,
      };
      await this.refresh(recipient.id, type, target.id, data);
    } catch (error) {
      this.logger.error(
        `Failed to send comment notification: ${errorMessage(error)}`,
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
      images?: string[];
    },
  ) {
    const type = NotificationType.DEPARTMENT_POST;
    const department = await tx.department.findUniqueOrThrow({
      where: { id: post.departmentId },
      select: { name: true },
    });
    const eligible = {
      ...notifiable(type),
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
    const preview = postPreview(post);
    const data = {
      title: post.parentId
        ? `New reply in ${department.name}`
        : `New post in ${department.name}`,
      body: preview,
      targetKind: 'DEPARTMENT_POST' as const,
      fellowshipId: null,
    };
    // One notification per department, refreshed by new activity, so a busy wall doesn't flood people.
    await this.refreshWallNotices(
      tx,
      recipients,
      type,
      post.departmentId,
      data,
    );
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
      images?: string[];
    },
  ) {
    const type = NotificationType.GROUP_POST;
    const group = await tx.group.findUniqueOrThrow({
      where: { id: post.groupId },
      select: { name: true },
    });
    const eligible = {
      ...notifiable(type),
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
    const preview = postPreview(post);
    const data = {
      title: post.parentId
        ? `New reply in ${group.name}`
        : `New post in ${group.name}`,
      body: preview,
      targetKind: 'GROUP' as const,
      fellowshipId: null,
      groupId: post.groupId,
    };
    await this.refreshWallNotices(tx, recipients, type, post.groupId, data);
  }

  /** One notification per person for a wall: the latest activity replaces it, unread again. */
  private async refreshWallNotices(
    tx: Prisma.TransactionClient,
    recipients: { userId: string }[],
    type: NotificationType,
    targetId: string,
    data: Omit<
      Prisma.NotificationUncheckedCreateInput,
      'userId' | 'type' | 'targetId'
    >,
  ) {
    for (const { userId } of recipients) {
      await tx.notification.upsert({
        where: { userId_type_targetId: { userId, type, targetId } },
        create: { userId, type, targetId, ...data },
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
      const recipient = await this.recipient(target.recipientUserId, type);
      if (!recipient) return;
      const data = {
        title: target.title,
        body: target.body,
        targetKind: target.kind,
        fellowshipId: target.kind === 'FELLOWSHIP' ? target.id : null,
        groupId: target.kind === 'GROUP' ? target.id : null,
      };
      await this.refresh(recipient.id, type, target.id, data);
    } catch (error) {
      this.logger.error(
        `Failed to send membership notification: ${errorMessage(error)}`,
      );
    }
  }

  /** A spouse request, or the answer to one. It opens the recipient's own profile. */
  async spouse(target: {
    recipientUserId: string;
    title: string;
    body: string;
    /** The other member: one notice per pair, refreshed as things change. */
    otherMemberId: string;
  }) {
    const type = NotificationType.SPOUSE;
    try {
      const recipient = await this.recipient(target.recipientUserId, type);
      if (!recipient) return;
      await this.refresh(recipient.id, type, target.otherMemberId, {
        title: target.title,
        body: target.body,
        targetKind: 'SPOUSE',
        fellowshipId: null,
        groupId: null,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send spouse notification: ${errorMessage(error)}`,
      );
    }
  }

  /**
   * Help Bank news for one person: a decision on their offer, or an offer marked as gone to them.
   * One notice per offer, refreshed as things change.
   */
  async helpBank(target: {
    recipientUserId: string;
    offerId: string;
    title: string;
    body: string;
  }) {
    const type = NotificationType.HELP_BANK;
    try {
      const recipient = await this.recipient(target.recipientUserId, type);
      if (!recipient) return;
      await this.refresh(recipient.id, type, target.offerId, {
        title: target.title,
        body: target.body,
        targetKind: 'HELP_BANK',
        fellowshipId: null,
        groupId: null,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send Help Bank notification: ${errorMessage(error)}`,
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
          ...notifiable(type),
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
            ...notifiable(type),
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
