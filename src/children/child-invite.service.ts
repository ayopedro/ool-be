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
import type { InviteChildDto } from './children.dto';

/**
 * Once a child is old enough, a guardian can give them their own account. The child gets the
 * usual invitation email, their date of birth moves to their new profile, and the child record
 * is removed from every guardian's profile.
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
    if (!child.canHaveAccount)
      throw new BadRequestException(
        `${child.firstName} can have their own account from age ${MIN_ACCOUNT_AGE}`,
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
    await this.prisma.$transaction([
      this.prisma.member.updateMany({
        where: { userId: result.userId, dateOfBirth: null },
        data: { dateOfBirth: new Date(`${child.dateOfBirth}T00:00:00.000Z`) },
      }),
      this.prisma.child.delete({ where: { id: childId } }),
    ]);
    return { name: child.name, email: dto.email.trim().toLowerCase() };
  }
}
