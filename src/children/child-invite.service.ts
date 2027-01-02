import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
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
    if (result.status === 'existing')
      throw new ConflictException(
        'That email address already has an account. Use a different one.',
      );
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
    return { name: child.name, email: dto.email.trim().toLowerCase() };
  }
}
