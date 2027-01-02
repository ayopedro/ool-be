import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { memberName, memberNameSelect } from '../members/member-name';
import { PrismaService } from '../database/prisma.service';
import { AccountInvitesService } from '../newcomers/account-invites.service';
import { MIN_ACCOUNT_AGE } from './child-age';
import { presentChild } from './child-present';
import { ChildrenService } from './children.service';
import { parseBirthday, utcDay } from '../members/member-birthday';
import { AgeBand } from '../generated/prisma/enums';
import type { InviteChildDto } from './children.dto';

/**
 * Once a child is old enough, a guardian can give them their own account. The child gets the
 * usual invitation email and their birthday and age range go on their new profile. The child record
 * stays, linked to the account, so they remain in their parents' family; from then on their own
 * profile holds their name and birthday.
 */
@Injectable()
export class ChildInviteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildrenService,
    private readonly invites: AccountInvitesService,
    private readonly notifications: NotificationsService,
  ) {}

  async invite(
    userId: string,
    childId: string,
    dto: InviteChildDto,
    now = new Date(),
  ) {
    const memberId = await this.children.memberId(userId);
    const child = presentChild(
      await this.children.guarded(memberId, childId),
      now,
    );
    if (child.account)
      throw new ConflictException(
        `${child.firstName} already has their own account`,
      );
    if (!child.canHaveAccount)
      throw new BadRequestException(
        `${child.firstName} can have their own account from age ${MIN_ACCOUNT_AGE}, once they're in the 15 to 17 range`,
      );
    const result = await this.invites.inviteOrLink({
      email: dto.email,
      firstName: child.firstName,
      lastName: child.lastName,
    });
    // They signed up themselves: ask them to confirm they're this child.
    if (result.status === 'existing')
      return this.askToLink(memberId, child, result.userId, dto.email);
    const member = await this.prisma.member.findUnique({
      where: { userId: result.userId },
      select: { id: true },
    });
    await this.prisma.$transaction([
      this.prisma.member.updateMany({
        // Their own profile gets the birthday and age range, never the year.
        where: { userId: result.userId, birthMonth: null, ageBand: null },
        data: {
          ...parseBirthday(child.birthday),
          // 15–17: the youngest range for an account.
          ageBand: AgeBand.UNDER_18,
          ageBandSetOn: utcDay(now),
        },
      }),
      ...(member
        ? [
            this.prisma.child.update({
              where: { id: childId },
              data: { memberId: member.id },
            }),
          ]
        : []),
    ]);
    return {
      name: child.name,
      email: dto.email.trim().toLowerCase(),
      status: 'invited' as const,
    };
  }

  private async askToLink(
    guardianId: string,
    child: { id: string; name: string; guardians: { memberId: string }[] },
    userId: string,
    email: string,
  ) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true, childRecord: { select: { id: true } } },
    });
    if (!member || child.guardians.some((g) => g.memberId === member.id))
      throw new ConflictException(
        'That email address already has an account. Use a different one.',
      );
    if (member.childRecord)
      throw new ConflictException(
        'That account is already linked to a child in a family',
      );
    const guardian = await this.prisma.member.findUniqueOrThrow({
      where: { id: guardianId },
      select: memberNameSelect,
    });
    await this.prisma.childLinkRequest.upsert({
      where: { childId: child.id },
      create: {
        childId: child.id,
        memberId: member.id,
        requestedById: guardianId,
      },
      update: { memberId: member.id, requestedById: guardianId },
    });
    await this.notifications.spouse({
      recipientUserId: userId,
      title: `${memberName(guardian)} listed you as their child`,
      body: 'Confirm it on your profile to join their family in Oasis Connect.',
      otherMemberId: child.id,
    });
    return {
      name: child.name,
      email: email.trim().toLowerCase(),
      status: 'requested' as const,
    };
  }

  /** Requests for the signed-in member to confirm they're someone's child. */
  async requests(userId: string) {
    const memberId = await this.children.memberId(userId);
    const rows = await this.prisma.childLinkRequest.findMany({
      where: { memberId },
      orderBy: { createdAt: 'asc' },
      select: {
        childId: true,
        child: {
          select: {
            firstName: true,
            lastName: true,
            guardians: {
              orderBy: { createdAt: 'asc' },
              select: { member: { select: memberNameSelect } },
            },
          },
        },
      },
    });
    return rows.map(({ childId, child }) => ({
      childId,
      childName: `${child.firstName} ${child.lastName}`,
      parents: child.guardians.map(({ member }) => memberName(member)),
    }));
  }

  /**
   * They confirm: their account is linked to the child record, so they appear once, in their
   * family. Their profile gets the child's birthday and age range if it has none.
   */
  async accept(userId: string, childId: string, now = new Date()) {
    const memberId = await this.children.memberId(userId);
    const request = await this.prisma.childLinkRequest.findUnique({
      where: { childId },
      select: {
        memberId: true,
        requestedBy: { select: { user: { select: { id: true } } } },
        child: {
          select: {
            memberId: true,
            birthMonth: true,
            birthDay: true,
            firstName: true,
          },
        },
      },
    });
    if (!request || request.memberId !== memberId)
      throw new NotFoundException('Request not found');
    if (request.child.memberId)
      throw new ConflictException('This child already has an account linked');
    const member = await this.prisma.member.findUniqueOrThrow({
      where: { id: memberId },
      select: { ...memberNameSelect, childRecord: { select: { id: true } } },
    });
    if (member.childRecord)
      throw new ConflictException('You are already linked to a family');
    await this.prisma.$transaction([
      this.prisma.child.update({
        where: { id: childId },
        data: { memberId },
      }),
      this.prisma.member.updateMany({
        where: { id: memberId, birthMonth: null, ageBand: null },
        data: {
          birthMonth: request.child.birthMonth,
          birthDay: request.child.birthDay,
          ageBand: AgeBand.UNDER_18,
          ageBandSetOn: utcDay(now),
        },
      }),
      this.prisma.childLinkRequest.delete({ where: { childId } }),
    ]);
    await this.notifications.spouse({
      recipientUserId: request.requestedBy.user.id,
      title: `${memberName(member)} confirmed they're your child`,
      body: 'Their own account is now linked in your family.',
      otherMemberId: childId,
    });
    return { childId, linked: true };
  }

  /** They say it isn't them, or a guardian takes the request back. */
  async decline(userId: string, childId: string) {
    const memberId = await this.children.memberId(userId);
    const request = await this.prisma.childLinkRequest.findUnique({
      where: { childId },
      select: {
        memberId: true,
        child: { select: { guardians: { select: { memberId: true } } } },
      },
    });
    if (!request) throw new NotFoundException('Request not found');
    const isGuardian = request.child.guardians.some(
      (guardian) => guardian.memberId === memberId,
    );
    if (request.memberId !== memberId && !isGuardian)
      throw new ForbiddenException('This request is not yours');
    await this.prisma.childLinkRequest.delete({ where: { childId } });
    return { childId, removed: true };
  }
}
