import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AccountInvitesService } from '../newcomers/account-invites.service';
import type { SpouseWithoutAccountDto } from './spouses.dto';
import {
  chosenFamilyName,
  familyNameOptions,
  familySurnames,
} from '../children/family-name';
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
  spouseFirstName: true,
  spouseLastName: true,
  spouseEmail: true,
  familyName: true,
} as const;

/** Clears a spouse without an account, once they're linked or removed. */
const noUnlistedSpouse = {
  spouseFirstName: null,
  spouseLastName: null,
  spouseEmail: null,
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
  private readonly logger = new Logger(SpousesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly invites: AccountInvitesService,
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
    // Someone who added this member by email, before they had an account, asks them now.
    await this.askFromEmail(userId).catch((error: unknown) =>
      this.logger.warn(`Could not check for spouse requests: ${String(error)}`),
    );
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
      /** A spouse without an account, only as this member gave them. */
      withoutAccount:
        !me.spouseId && me.spouseFirstName && me.spouseLastName
          ? {
              firstName: me.spouseFirstName,
              lastName: me.spouseLastName,
              name: `${me.spouseFirstName} ${me.spouseLastName}`,
              email: me.spouseEmail,
            }
          : null,
      ...this.familyNames(me, spouse),
    };
  }

  /** The family names the couple can choose from, and the one they chose (null: automatic). */
  private familyNames(
    me: Person,
    spouse: Pick<Person, 'lastName' | 'familyName'> | null,
  ) {
    const lastNames = [
      me.lastName,
      spouse?.lastName ?? (!me.spouseId ? me.spouseLastName : null) ?? '',
    ];
    const familyName = chosenFamilyName(
      [me.familyName, spouse?.familyName],
      lastNames,
    );
    const couple = Boolean(spouse || me.spouseLastName);
    return {
      familyName,
      familyNameOptions: familyNameOptions(lastNames),
      /** "Shaw-Carter family", as admins see it; null without a spouse. */
      familyNameShown: couple
        ? `${familyName ?? familySurnames(lastNames).join(' & ')} family`
        : null,
    };
  }

  /**
   * Chooses the family name from the names their surnames allow, or null to work it out. It's the
   * couple's: a linked spouse gets the same choice.
   */
  async setFamilyName(userId: string, name: string | null) {
    const me = await this.me(userId);
    const spouse = me.spouseId
      ? await this.prisma.member.findUnique({
          where: { id: me.spouseId },
          select: person,
        })
      : null;
    const chosen = name?.trim() || null;
    if (
      chosen &&
      !this.familyNames(me, spouse).familyNameOptions.includes(chosen)
    )
      throw new BadRequestException(
        'Choose a family name made from your surnames.',
      );
    await this.prisma.member.updateMany({
      where: { id: { in: [me.id, ...(spouse ? [spouse.id] : [])] } },
      data: { familyName: chosen },
    });
    return this.mine(userId);
  }

  /**
   * Adds a spouse who has no account: their name, and optionally their email. If the email
   * already has an account, they're sent the usual request instead.
   */
  async addWithoutAccount(userId: string, dto: SpouseWithoutAccountDto) {
    const me = await this.me(userId);
    if (me.spouseId)
      throw new ConflictException(
        'You already have a spouse. Remove them first.',
      );
    const email = dto.email?.trim().toLowerCase() || null;
    const existing = email ? await this.memberWithEmail(email) : null;
    if (existing?.id === me.id)
      throw new BadRequestException('You can’t add yourself as your spouse');
    await this.prisma.member.update({
      where: { id: me.id },
      data: {
        spouseFirstName: dto.firstName.trim(),
        spouseLastName: dto.lastName.trim(),
        // Kept only until the request goes.
        spouseEmail: existing ? null : email,
      },
    });
    if (existing) {
      await this.request(userId, existing.id);
      return { ...(await this.mine(userId)), alreadyHasAccount: true };
    }
    return { ...(await this.mine(userId)), alreadyHasAccount: false };
  }

  async removeWithoutAccount(userId: string) {
    const me = await this.me(userId);
    await this.prisma.member.update({
      where: { id: me.id },
      data: noUnlistedSpouse,
    });
    return this.mine(userId);
  }

  /**
   * Emails a spouse without an account a link to join. Their spouse request is waiting when they
   * finish signing up. If the email already has an account, the usual request goes instead.
   */
  async inviteWithoutAccount(userId: string) {
    const me = await this.me(userId);
    if (!me.spouseFirstName || !me.spouseLastName || !me.spouseEmail)
      throw new BadRequestException(
        'Add your spouse’s email address to invite them',
      );
    const result = await this.invites.inviteOrLink({
      email: me.spouseEmail,
      firstName: me.spouseFirstName,
      lastName: me.spouseLastName,
    });
    const spouse = await this.prisma.member.findUnique({
      where: { userId: result.userId },
      select: { id: true },
    });
    if (!spouse) throw new ConflictException('That email can’t be invited');
    if (result.status === 'existing') {
      await this.prisma.member.update({
        where: { id: me.id },
        data: { spouseEmail: null },
      });
      await this.request(userId, spouse.id);
    } else {
      await this.waitFor(me.id, spouse.id);
    }
    return { ...(await this.mine(userId)), invited: result.status };
  }

  /** Every 10 minutes: spouses added by email who have since signed up get the request. */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async askNewAccounts() {
    const waiting = await this.prisma.member.findMany({
      where: { spouseEmail: { not: null }, spouseId: null },
      select: { spouseEmail: true },
      take: 500,
    });
    const emails = [...new Set(waiting.map((row) => row.spouseEmail!))];
    if (!emails.length) return 0;
    const users = await this.prisma.user.findMany({
      where: { email: { in: emails }, deletedAt: null, ...ACTIVE_USER },
      select: { id: true },
    });
    let asked = 0;
    for (const user of users) asked += await this.askFromEmail(user.id);
    return asked;
  }

  /** Members who gave this account's email for their spouse send them the request. */
  private async askFromEmail(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null, ...ACTIVE_USER },
      select: { email: true, member: { select: { id: true, spouseId: true } } },
    });
    if (!user?.member || user.member.spouseId) return 0;
    const spouse = user.member;
    const askers = await this.prisma.member.findMany({
      where: {
        spouseEmail: user.email,
        spouseId: null,
        id: { not: spouse.id },
      },
      select: person,
    });
    let asked = 0;
    for (const asker of askers) {
      // Kept while they're waiting on someone else, so it's tried again later.
      if (await this.waitFor(asker.id, spouse.id)) {
        await this.prisma.member.update({
          where: { id: asker.id },
          data: { spouseEmail: null },
        });
        asked += 1;
        await this.notifications.spouse({
          recipientUserId: userId,
          otherMemberId: asker.id,
          title: `${asker.firstName} ${asker.lastName} added you as their spouse`,
          body: 'Confirm it on your profile so your anniversary shows with both names.',
        });
      }
    }
    return asked;
  }

  /** A request from one to the other, unless one is already waiting. */
  private async waitFor(fromMemberId: string, toMemberId: string) {
    const existing = await this.prisma.spouseRequest.findUnique({
      where: { fromMemberId },
      select: { toMemberId: true },
    });
    if (existing) return false;
    await this.prisma.spouseRequest.create({
      data: { fromMemberId, toMemberId },
    });
    return true;
  }

  private async memberWithEmail(email: string) {
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null, ...ACTIVE_USER },
      select: { member: { select: { id: true } } },
    });
    return user?.member ?? null;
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
          // A spouse either of them added without an account is now this one.
          data: { weddingDate, ...noUnlistedSpouse },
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
