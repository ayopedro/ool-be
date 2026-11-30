import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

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
  | 'group_create'
  | 'group_update'
  | 'group_archive'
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
  | 'manual_lesson_update'
  | 'manual_lesson_delete'
  | 'event_create'
  | 'event_update'
  | 'announcement_create'
  | 'announcement_update'
  | 'announcement_delete'
  | 'announcement_publish'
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
  | 'bulletin_create'
  | 'bulletin_replace';

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: Logger,
  ) {}

  async record(action: AuditAction, userId: string): Promise<void> {
    try {
      await this.prisma.auditEvent.create({ data: { action, userId } });
    } catch {
      this.logger.error(
        `Failed to write audit event: ${action}`,
        AuditService.name,
      );
    }
  }

  async list(limit: number, offset: number) {
    if (
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(limit) ||
      offset < 0 ||
      offset > 2147483647 ||
      !Number.isSafeInteger(offset)
    ) {
      throw new BadRequestException('Invalid audit pagination');
    }
    return this.prisma.auditEvent.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: offset,
    });
  }
}
