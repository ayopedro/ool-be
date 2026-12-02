import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { canManagePrivateGroups } from '../groups/group-visibility';

export type AuditAction =
  | 'login'
  | 'logout'
  | 'password_change'
  | 'password_reset'
  | 'access_profile_create'
  | 'access_profile_update'
  | 'access_profile_delete'
  | 'access_role_assign'
  | 'member_profile_update'
  | 'member_admin_update'
  | 'member_suspension_update'
  | 'member_delete'
  | 'member_self_delete'
  | 'group_create'
  | 'group_update'
  | 'group_archive'
  | 'group_delete'
  | 'department_delete'
  | 'group_join'
  | 'group_leave'
  | 'group_member_add'
  | 'group_member_remove'
  | 'group_request_approve'
  | 'group_request_reject'
  | 'department_create'
  | 'department_update'
  | 'department_archive'
  | 'department_restore'
  | 'department_member_add'
  | 'department_member_remove'
  | 'fellowship_create'
  | 'fellowship_update'
  | 'fellowship_membership_request'
  | 'fellowship_membership_approve'
  | 'fellowship_membership_reject'
  | 'fellowship_post_create'
  | 'fellowship_reply_create'
  | 'fellowship_post_delete'
  | 'manual_lesson_create'
  | 'department_post_delete'
  | 'newcomer_create'
  | 'newcomer_update'
  | 'newcomer_invite'
  | 'group_post_delete'
  | 'quiz_update'
  | 'trivia_question_create'
  | 'trivia_question_update'
  | 'class_quiz_create'
  | 'class_quiz_update'
  | 'class_quiz_open'
  | 'class_quiz_close'
  | 'class_quiz_delete'
  | 'question_answer'
  | 'question_publish'
  | 'manual_lesson_update'
  | 'manual_lesson_delete'
  | 'event_create'
  | 'event_update'
  | 'announcement_create'
  | 'announcement_update'
  | 'announcement_delete'
  | 'announcement_publish'
  | 'announcement_submit'
  | 'announcement_reject'
  | 'event_submit'
  | 'event_publish'
  | 'event_reject'
  | 'feed_post_create'
  | 'feed_post_delete'
  | 'feed_comment_delete'
  | 'testimony_submit'
  | 'testimony_approve'
  | 'testimony_reject'
  | 'auth_email_settings_update'
  | 'newsletter_email_settings_update'
  | 'livestream_settings_update'
  | 'church_settings_update'
  | 'homepage_settings_update'
  | 'member_email_settings_update'
  | 'bulletin_create'
  | 'bulletin_replace'
  | 'roster_save'
  | 'roster_delete';

/**
 * A name that says who it was without spelling it out in full: "Ada B.".
 * People without a profile show as a masked email address.
 */
export function maskedName(
  user: {
    email: string;
    member: { firstName: string; lastName: string } | null;
  } | null,
) {
  if (!user) return 'Removed account';
  if (user.member) {
    const initial = user.member.lastName.trim().charAt(0);
    return `${user.member.firstName.trim()}${initial ? ` ${initial.toUpperCase()}.` : ''}`;
  }
  const [local, domain = ''] = user.email.split('@');
  return `${local.charAt(0)}•••@${domain}`;
}

const ACTION = /^[a-z_]{1,64}$/;

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: Logger,
  ) {}

  async record(
    action: AuditAction,
    userId: string,
    target?: { id?: string; label?: string; privateGroup?: boolean },
  ): Promise<void> {
    const targetId = target?.id?.slice(0, 100);
    const targetLabel = target?.label?.trim().slice(0, 200);
    try {
      const group = targetId && target?.privateGroup === undefined
        ? await this.prisma.group.findFirst({
            where: { isPrivate: true, OR: [{ id: targetId }, { slug: targetId }] },
            select: { id: true },
          })
        : null;
      await this.prisma.auditEvent.create({
        data: {
          action,
          userId,
          ...(targetId ? { targetId } : {}),
          ...(targetLabel ? { targetLabel } : {}),
          ...(target?.privateGroup || group ? { privateGroup: true } : {}),
        },
      });
    } catch {
      this.logger.error(
        `Failed to write audit event: ${action}`,
        AuditService.name,
      );
    }
  }

  async list(limit: number, offset: number, action?: string, user?: AuthenticatedUser) {
    if (
      (action !== undefined && !ACTION.test(action)) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(limit) ||
      offset < 0 ||
      offset > 2147483647 ||
      !Number.isSafeInteger(offset)
    ) {
      throw new BadRequestException('Invalid audit query');
    }
    const events = await this.prisma.auditEvent.findMany({
      where: action ? { action } : undefined,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: offset,
    });
    const users = events.length
      ? await this.prisma.user.findMany({
          where: { id: { in: [...new Set(events.map((e) => e.userId))] } },
          select: {
            id: true,
            email: true,
            member: { select: { firstName: true, lastName: true } },
          },
        })
      : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    const canSeePrivate = canManagePrivateGroups(user);
    return events.map(({ privateGroup, ...event }) => ({
      ...event,
      ...(privateGroup && !canSeePrivate ? { targetId: null, targetLabel: null } : {}),
      actor: maskedName(byId.get(event.userId) ?? null),
    }));
  }

  /** The actions that have been recorded, with how often, for filtering. */
  async actions() {
    const rows = await this.prisma.auditEvent.groupBy({
      by: ['action'],
      _count: { _all: true },
      orderBy: { action: 'asc' },
    });
    return rows.map((row) => ({ action: row.action, count: row._count._all }));
  }
}
