import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ACTIVE_USER } from '../auth/active-user';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { sharedWeddingDate } from './wedding-date';
import { retryOnConflict } from '../database/retry-on-conflict';

const person = {
  id: true,
  userId: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
  spouseId: true,
  weddingDate: true,
} as const;
type Person = Prisma.MemberGetPayload<{ select: typeof person }>;

const present = (
  member: Pick<Person, 'id' | 'firstName' | 'lastName' | 'photoUrl'>,
) => ({
  memberId: member.id,
  firstName: member.firstName,
  lastName: member.lastName,
  name: `${member.firstName} ${member.lastName}`,
  photoUrl: member.photoUrl,
});

const serializable = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
};

/**
 * Married couples. One member asks, the other confirms, and then they're linked both ways: their
 * anniversary shows once with both names, and either can add the other as a child's parent.
 */
@Injectable()
export class SpousesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  private async me(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: person,
    });
    if (!member) throw new NotFoundException('Member profile not found');
    return member;
  }

  /** Their spouse, the request they're waiting on, and requests waiting for them. */
  async mine(userId: string) {
    const me = await this.me(userId);
    const [spouse, sent, received] = await Promise.all([
      me.spouseId
        ? this.prisma.member.findUnique({
            where: { id: me.spouseId },
            select: person,
          })
        : null,
      this.prisma.spouseRequest.findUnique({
        where: { fromMemberId: me.id },
        select: { createdAt: true, to: { select: person } },
      }),
      this.prisma.spouseRequest.findMany({
        where: { toMemberId: me.id },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true, from: { select: person } },
      }),
    ]);
    return {
      spouse: spouse ? present(spouse) : null,
      sent: sent ? { ...present(sent.to), createdAt: sent.createdAt } : null,
      received: received.map((item) => ({
        ...present(item.from),
        createdAt: item.createdAt,
      })),
    };
  }

  /**
   * Asks another member to confirm. If they already asked this member, it confirms straight
   * away. A new request replaces one they were waiting on.
   */
  async request(userId: string, memberId: string) {
    const me = await this.me(userId);
    if (memberId === me.id)
      throw new BadRequestException('You can’t add yourself as your spouse');
    const other = await this.prisma.member.findFirst({
      where: { id: memberId, user: { deletedAt: null, ...ACTIVE_USER } },
      select: person,
    });
    if (!other) throw new NotFoundException('Member not found');
    this.checkFree(me, other);
    const theirs = await this.prisma.spouseRequest.findFirst({
      where: { fromMemberId: other.id, toMemberId: me.id },
      select: { fromMemberId: true },
    });
    if (theirs) return this.accept(userId, other.id);
    await this.prisma.spouseRequest.upsert({
      where: { fromMemberId: me.id },
      create: { fromMemberId: me.id, toMemberId: other.id },
      update: { toMemberId: other.id, createdAt: new Date() },
    });
    await this.notifications.spouse({
      recipientUserId: other.userId,
      otherMemberId: me.id,
      title: `${me.firstName} ${me.lastName} added you as their spouse`,
      body: 'Confirm it on your profile so your anniversary shows with both names.',
    });
    return this.mine(userId);
  }

  /** Takes back the request they sent. */
  async cancel(userId: string) {
    const me = await this.me(userId);
    await this.prisma.spouseRequest.deleteMany({
      where: { fromMemberId: me.id },
    });
    return this.mine(userId);
  }

  /** Confirms another member's request: links them both ways and shares one wedding date. */
  async accept(userId: string, fromMemberId: string) {
    const me = await this.me(userId);
    const other = await retryOnConflict(() =>
      this.prisma.$transaction(async (tx) => {
        const request = await tx.spouseRequest.findFirst({
          where: { fromMemberId, toMemberId: me.id },
          select: { from: { select: person } },
        });
        if (!request) throw new NotFoundException('Spouse request not found');
        const from = request.from;
        const current = await tx.member.findUniqueOrThrow({
          where: { id: me.id },
          select: person,
        });
        this.checkFree(current, from);
        const weddingDate = sharedWeddingDate(
          current.weddingDate,
          from.weddingDate,
        );
        // Only link people who are still free: the unique spouseId catches the rest.
        const linked = await tx.member.updateMany({
          where: { id: { in: [me.id, from.id] }, spouseId: null },
          data: { weddingDate },
        });
        if (linked.count !== 2)
          throw new ConflictException(
            'One of you is already linked to a spouse',
          );
        await tx.member.update({
          where: { id: me.id },
          data: { spouseId: from.id },
        });
        await tx.member.update({
          where: { id: from.id },
          data: { spouseId: me.id },
        });
        await tx.spouseRequest.deleteMany({
          where: {
            OR: [
              { fromMemberId: { in: [me.id, from.id] } },
              { toMemberId: { in: [me.id, from.id] } },
            ],
          },
        });
        return from;
      }, serializable),
    );
    await this.notifications.spouse({
      recipientUserId: other.userId,
      otherMemberId: me.id,
      title: `${me.firstName} ${me.lastName} confirmed you’re married`,
      body: 'Your anniversary will now show with both your names.',
    });
    return this.mine(userId);
  }

  /** Turns down another member's request. They aren't told why. */
  async decline(userId: string, fromMemberId: string) {
    const me = await this.me(userId);
    const removed = await this.prisma.spouseRequest.deleteMany({
      where: { fromMemberId, toMemberId: me.id },
    });
    if (!removed.count) throw new NotFoundException('Spouse request not found');
    return this.mine(userId);
  }

  /** Removes the link for both of them. Their wedding dates stay as they are. */
  async unlink(userId: string) {
    const me = await this.me(userId);
    if (!me.spouseId)
      throw new BadRequestException('You haven’t added a spouse');
    const spouseId = me.spouseId;
    const spouse = await this.prisma.$transaction(async (tx) => {
      await tx.member.updateMany({
        where: { id: { in: [me.id, spouseId] } },
        data: { spouseId: null },
      });
      return tx.member.findUnique({ where: { id: spouseId }, select: person });
    });
    if (spouse)
      await this.notifications.spouse({
        recipientUserId: spouse.userId,
        otherMemberId: me.id,
        title: `${me.firstName} ${me.lastName} removed you as their spouse`,
        body: 'Your anniversary will show on its own again.',
      });
    return this.mine(userId);
  }

  private checkFree(me: Person, other: Person) {
    if (me.spouseId === other.id)
      throw new ConflictException('You’re already linked to each other');
    if (me.spouseId)
      throw new ConflictException(
        'You already have a spouse. Remove them first.',
      );
    if (other.spouseId)
      throw new ConflictException(
        `${other.firstName} is already linked to a spouse`,
      );
    // Throws if the dates disagree, before anyone is asked.
    sharedWeddingDate(me.weddingDate, other.weddingDate);
  }
}
