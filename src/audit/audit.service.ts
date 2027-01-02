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
  | 'member_password_reset'
  | 'member_delete'
  | 'member_self_delete'
  | 'member_dates_view'
  | 'children_admin_view'
  | 'child_create'
  | 'child_update'
  | 'child_remove'
  | 'child_guardian_add'
  | 'child_invite'
  | 'child_link_accept'
  | 'child_link_decline'
  | 'spouse_without_account'
  | 'family_name'
  | 'spouse_invite'
  | 'report_resolve'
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
  | 'fellowship_leader_change'
  | 'fellowship_member_remove'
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
  | 'recognition_delete'
  | 'testimony_submit'
  | 'testimony_approve'
  | 'testimony_reject'
  | 'auth_email_settings_update'
  | 'newsletter_email_settings_update'
  | 'email_suppression_remove'
  | 'livestream_settings_update'
  | 'church_settings_update'
  | 'church_profile_update'
  | 'homepage_settings_update'
  | 'declaration_create'
  | 'declaration_update'
  | 'declaration_delete'
  | 'declaration_reorder'
  | 'member_email_settings_update'
  | 'spouse_request'
  | 'spouse_confirm'
  | 'spouse_unlink'
  | 'bulletin_create'
  | 'bulletin_replace'
  | 'bulletin_delete'
  | 'devotionals_import'
  | 'devotionals_delete'
  | 'roster_save'
  | 'team_helper_set'
  | 'roster_delete'
  // Getting in: where people get stuck.
  | 'signup'
  | 'signup_google'
  | 'email_verified'
  | 'signup_complete'
  | 'login_failed'
  | 'code_failed'
  | 'password_reset_request'
  // What members do once they're in.
  | 'page_view'
  | 'onboarding_complete'
  | 'profile_photo_update'
  | 'profile_photo_remove'
  | 'member_email_preferences_update'
  | 'calendar_feed_reset'
  | 'department_join_request'
  | 'department_join_cancel'
  | 'department_request_decline'
  | 'department_post_create'
  | 'department_reply_create'
  | 'department_event_delete'
  | 'group_post_create'
  | 'group_reply_create'
  | 'group_event_delete'
  | 'feed_comment_create'
  | 'feed_reaction'
  | 'feed_reaction_remove'
  | 'comment_reaction'
  | 'comment_reaction_remove'
  | 'testimony_reaction'
  | 'testimony_reaction_remove'
  | 'prayer_pray'
  | 'prayer_unpray'
  | 'help_offer_create'
  | 'help_offer_update'
  | 'help_offer_close'
  | 'help_offer_handover'
  | 'help_offer_handover_remove'
  | 'help_bank_terms_accept'
  | 'help_offer_interest'
  | 'help_offer_withdraw'
  | 'help_request_create'
  | 'help_offer_review'
  | 'help_request_review'
  | 'question_status_update'
  | 'trivia_answer'
  | 'lesson_quiz_attempt'
  | 'newcomer_note_add'
  | 'newsletter_send'
  | 'newsletter_retry'
  | 'newsletter_cancel';

/** Frequent, low-signal events: shown when you look at one person or ask for them by name. */
export const BACKGROUND_ACTIONS = ['page_view'];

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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A page in the app: a path only, no query string or fragment. */
const PAGE = /^\/[A-Za-z0-9\-._~/%:@]{0,199}$/;
const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};
/** The same page again within this long is the same visit. */
const VISIT_WINDOW_MS = 10 * 60 * 1000;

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
      const group =
        targetId && target?.privateGroup === undefined
          ? await this.prisma.group.findFirst({
              where: {
                isPrivate: true,
                OR: [{ id: targetId }, { slug: targetId }],
              },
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

  /** Notes that someone opened a page, once per page every ten minutes. */
  async visit(userId: string, path: unknown) {
    if (typeof path !== 'string') throw new BadRequestException('Invalid page');
    const page = path.split(/[?#]/)[0];
    if (!PAGE.test(page)) throw new BadRequestException('Invalid page');
    const recent = await this.prisma.auditEvent.findFirst({
      where: {
        userId,
        action: 'page_view',
        targetLabel: page,
        createdAt: { gte: new Date(Date.now() - VISIT_WINDOW_MS) },
      },
      select: { id: true },
    });
    if (recent) return;
    // A private group's page names the group: hidden like other private group activity.
    const slug = /\/groups\/([^/]+)/.exec(page)?.[1];
    const privateGroup = slug
      ? Boolean(
          await this.prisma.group.findFirst({
            where: {
              isPrivate: true,
              OR: [{ slug: safeDecode(slug) }, { id: slug }],
            },
            select: { id: true },
          }),
        )
      : false;
    await this.record('page_view', userId, { label: page, privateGroup });
  }

  async list(
    limit: number,
    offset: number,
    action?: string,
    user?: AuthenticatedUser,
    userId?: string,
  ) {
    if (
      (action !== undefined && !ACTION.test(action)) ||
      (userId !== undefined && !UUID.test(userId)) ||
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
      where: {
        ...(userId ? { userId } : {}),
        // Page visits fill the log quickly: shown for one person, or when asked for.
        ...(action
          ? { action }
          : userId
            ? {}
            : { action: { notIn: BACKGROUND_ACTIONS } }),
      },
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
      ...(privateGroup && !canSeePrivate
        ? { targetId: null, targetLabel: null }
        : {}),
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
