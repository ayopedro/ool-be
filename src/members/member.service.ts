import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma } from '../generated/prisma/client';
import { AgeBand, MemberGender } from '../generated/prisma/enums';
import { PrismaService } from '../database/prisma.service';
import { ageBandFor, parseDateOfBirth } from './member-age';
import { assertOldEnoughForAccount } from '../children/child-age';
import {
  birthdayOf,
  openBirthDate,
  sealBirthDate,
} from '../personal-data/birth-date';

const DATES_LOCKED =
  'Gender, date of birth and wedding date cannot be changed once set. Contact an admin for corrections.';

/** Profile changes without the date of birth: for when the same one is sent again. */
function withoutBirthDate<T extends object>(data: T) {
  const {
    encryptedDateOfBirth: _encrypted,
    birthMonth: _month,
    birthDay: _day,
    dateOfBirth: _legacy,
    ...rest
  } = data as T & Record<string, unknown>;
  return rest as T;
}

/** A member's own date of birth: valid, and old enough to have an account. */
function ownDateOfBirth(value: string | null) {
  const date = parseDateOfBirth(value);
  assertOldEnoughForAccount(date);
  return date;
}
import { celebrationStartDate, upcomingCelebrations } from './celebrations';
import {
  addOwnerToCommunities,
  lockOwnerMemberships,
} from './owner-memberships';
import {
  CelebrationQueryDto,
  MemberQueryDto,
  type MemberSort,
  MemberStatus,
  UpdateMemberDto,
  UpdateMemberDatesDto,
  UpdateOwnMemberDto,
} from './member.dto';
import { ACTIVE_USER } from '../auth/active-user';
import { pageResult, pageWindow } from '../common/pagination';

const memberSelect = {
  id: true,
  firstName: true,
  lastName: true,
  phone: true,
  gender: true,
  encryptedDateOfBirth: true,
  birthMonth: true,
  birthDay: true,
  weddingDate: true,
  celebrationsVisible: true,
  emailVisible: true,
  phoneVisible: true,
  photoUrl: true,
  user: {
    select: {
      email: true,
      isActive: true,
      emailVerified: true,
      isSuspended: true,
      lastLogin: true,
    },
  },
} satisfies Prisma.MemberSelect;

type MemberRecord = Prisma.MemberGetPayload<{ select: typeof memberSelect }>;

function status(user: MemberRecord['user']): MemberStatus {
  if (user.isSuspended) return MemberStatus.SUSPENDED;
  return user.isActive && user.emailVerified
    ? MemberStatus.ACTIVE
    : MemberStatus.INACTIVE;
}

function presentMember(member: MemberRecord, admin: boolean, now = new Date()) {
  return {
    id: member.id,
    firstName: member.firstName,
    lastName: member.lastName,
    name: `${member.firstName} ${member.lastName}`,
    photoUrl: member.photoUrl,
    // Members choose whether other members see their email and phone; admins always do.
    email: admin || member.emailVisible ? member.user.email : null,
    phone: admin || member.phoneVisible ? member.phone : null,
    gender: member.gender,
    // Age bands are for the church's anonymous statistics: only admins see them per person.
    ageBand: admin
      ? ageBandFor(openBirthDate(member.encryptedDateOfBirth), now)
      : null,
    ...(admin
      ? { status: status(member.user), lastLogin: member.user.lastLogin }
      : {}),
  };
}

function searchWhere(
  search: string | undefined,
  admin: boolean,
): Prisma.MemberWhereInput {
  const term = search?.trim();
  if (!term) return {};
  return {
    OR: [
      {
        AND: term.split(/\s+/).map((part) => ({
          OR: [
            { firstName: { contains: part, mode: 'insensitive' } },
            { lastName: { contains: part, mode: 'insensitive' } },
          ],
        })),
      },
      ...(admin
        ? [
            {
              user: { email: { contains: term, mode: 'insensitive' as const } },
            },
          ]
        : []),
    ],
  };
}

/** Members sort by last name unless an admin chooses another order. */
function memberOrder(
  sort?: MemberSort,
): Prisma.MemberOrderByWithRelationInput[] {
  const byName: Prisma.MemberOrderByWithRelationInput[] = [
    { lastName: 'asc' },
    { firstName: 'asc' },
    { id: 'asc' },
  ];
  switch (sort) {
    case 'first-name':
      return [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }];
    case 'name-desc':
      return [{ lastName: 'desc' }, { firstName: 'desc' }, { id: 'desc' }];
    case 'recent-login':
      return [
        { user: { lastLogin: { sort: 'desc', nulls: 'last' } } },
        ...byName,
      ];
    case 'least-recent-login':
      return [
        { user: { lastLogin: { sort: 'asc', nulls: 'first' } } },
        ...byName,
      ];
    default:
      return byName;
  }
}

function statusWhere(value?: MemberStatus): Prisma.UserWhereInput {
  const live = { deletedAt: null };
  switch (value) {
    case MemberStatus.ACTIVE:
      return { ...live, ...ACTIVE_USER };
    case MemberStatus.INACTIVE:
      return {
        ...live,
        isSuspended: false,
        OR: [{ isActive: false }, { emailVerified: false }],
      };
    case MemberStatus.SUSPENDED:
      return { ...live, isSuspended: true };
    default:
      return live;
  }
}

/** Everyone a celebration is for: one member, or both spouses on their anniversary. */
const celebrated = (item: {
  memberId: string;
  partner?: { memberId: string };
}) => (item.partner ? [item.memberId, item.partner.memberId] : [item.memberId]);

@Injectable()
export class MemberService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    query: MemberQueryDto & { sort?: MemberSort },
    admin: boolean,
    requestedStatus?: MemberStatus,
  ) {
    const where: Prisma.MemberWhereInput = {
      ...searchWhere(query.search, admin),
      user: statusWhere(admin ? requestedStatus : MemberStatus.ACTIVE),
    };
    const [members, total] = await Promise.all([
      this.prisma.member.findMany({
        where,
        select: memberSelect,
        orderBy: memberOrder(admin ? query.sort : undefined),
        ...pageWindow(query),
      }),
      this.prisma.member.count({ where }),
    ]);
    const now = new Date();
    return {
      ...pageResult(
        members.map((member) => presentMember(member, admin, now)),
        total,
        query,
      ),
    };
  }

  async overview() {
    const [active, inactive, suspended, gender, visibleBirthDates] =
      await Promise.all([
        this.prisma.member.count({
          where: { user: statusWhere(MemberStatus.ACTIVE) },
        }),
        this.prisma.member.count({
          where: { user: statusWhere(MemberStatus.INACTIVE) },
        }),
        this.prisma.member.count({
          where: { user: statusWhere(MemberStatus.SUSPENDED) },
        }),
        this.prisma.member.groupBy({ by: ['gender'], _count: { _all: true } }),
        this.prisma.member.findMany({
          // Every member who has added a date of birth counts towards the age statistics.
          where: { encryptedDateOfBirth: { not: null } },
          select: { encryptedDateOfBirth: true },
        }),
      ]);
    const now = new Date();
    const counts = new Map<AgeBand, number>();
    for (const { encryptedDateOfBirth } of visibleBirthDates) {
      const band = ageBandFor(openBirthDate(encryptedDateOfBirth), now);
      if (band) counts.set(band, (counts.get(band) ?? 0) + 1);
    }
    const ageBands = Object.values(AgeBand)
      .filter((band) => counts.has(band))
      .map((ageBand) => ({ ageBand, _count: { _all: counts.get(ageBand)! } }));
    return {
      total: active + inactive + suspended,
      active,
      inactive,
      suspended,
      gender,
      ageBands,
    };
  }

  async own(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: memberSelect,
    });
    if (!member) throw new NotFoundException('Member profile not found');
    const dateOfBirth = openBirthDate(member.encryptedDateOfBirth);
    return {
      ...presentMember(member, false),
      ageBand: ageBandFor(dateOfBirth, new Date()),
      dateOfBirth: dateOfBirth?.toISOString().slice(0, 10) ?? null,
      weddingDate: member.weddingDate?.toISOString().slice(0, 10) ?? null,
      celebrationsVisible: member.celebrationsVisible,
      // Your own details are always shown to you, with your sharing choices.
      email: member.user.email,
      phone: member.phone,
      emailVisible: member.emailVisible,
      phoneVisible: member.phoneVisible,
    };
  }

  /** Sets the signed-in member's photo and returns the one it replaced, if any. */
  async setPhoto(userId: string, photoUrl: string | null) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true, photoUrl: true },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    await this.prisma.member.update({
      where: { id: member.id },
      data: { photoUrl },
    });
    return member.photoUrl;
  }

  /**
   * Marks the welcome step as done, so it isn't shown again. Their gender and date of birth must
   * be on their profile first: the welcome step asks for both.
   */
  async finishOnboarding(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: {
        id: true,
        onboardedAt: true,
        gender: true,
        encryptedDateOfBirth: true,
      },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    if (member.onboardedAt) return { onboardedAt: member.onboardedAt };
    if (
      member.gender === MemberGender.UNSPECIFIED ||
      !member.encryptedDateOfBirth
    )
      throw new BadRequestException(
        'Add your gender and date of birth to finish setting up your profile',
      );
    return this.prisma.member.update({
      where: { id: member.id },
      data: { onboardedAt: new Date() },
      select: { onboardedAt: true },
    });
  }

  /**
   * A member's profile as other members see it: contact details, what they belong to, the
   * celebrations they chose to share and their latest posts.
   */
  async profile(viewerUserId: string, id: string, now = new Date()) {
    const member = await this.prisma.member.findFirst({
      where: { id, user: statusWhere(MemberStatus.ACTIVE) },
      select: {
        ...memberSelect,
        userId: true,
        groups: {
          where: {
            group: {
              archivedAt: null,
              OR: [
                { isPrivate: false },
                { members: { some: { member: { userId: viewerUserId } } } },
                { leaderMember: { userId: viewerUserId } },
              ],
            },
          },
          select: { group: { select: { id: true, slug: true, name: true } } },
        },
        departments: {
          where: { department: { archived: false, isPublic: true } },
          select: {
            department: { select: { id: true, slug: true, name: true } },
          },
        },
        fellowships: {
          select: {
            fellowship: { select: { id: true, slug: true, name: true } },
          },
        },
        memberPosts: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 5,
          select: { id: true, content: true, createdAt: true },
        },
      },
    });
    if (!member) throw new NotFoundException('Member not found');
    const dayMonth = (date: Date | null) =>
      member.celebrationsVisible && date
        ? { month: date.getUTCMonth() + 1, day: date.getUTCDate() }
        : null;
    const isSelf = member.userId === viewerUserId;
    return {
      ...presentMember(member, isSelf, now),
      isSelf,
      birthday: dayMonth(birthdayOf(member)),
      weddingAnniversary: dayMonth(member.weddingDate),
      groups: member.groups.map((entry) => entry.group),
      departments: member.departments.map((entry) => entry.department),
      fellowships: member.fellowships.map((entry) => entry.fellowship),
      recentPosts: member.memberPosts,
    };
  }

  /**
   * Upcoming opted-in celebrations. For today's, `wishedByMe` says whether the viewer has already
   * shared a post in the last day mentioning that person (how "Send wishes" works).
   */
  async celebrations(
    query: CelebrationQueryDto,
    now = new Date(),
    viewerUserId?: string,
  ) {
    const members = await this.prisma.member.findMany({
      where: {
        celebrationsVisible: true,
        user: statusWhere(MemberStatus.ACTIVE),
        OR: [{ birthMonth: { not: null } }, { weddingDate: { not: null } }],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        birthMonth: true,
        birthDay: true,
        weddingDate: true,
        spouseId: true,
      },
    });
    const items = upcomingCelebrations(
      members.map((member) => ({ ...member, dateOfBirth: birthdayOf(member) })),
      celebrationStartDate(query.from, now),
      query.days,
    );
    const today = items.filter((item) => item.daysAway === 0);
    const posts =
      viewerUserId && today.length
        ? await this.prisma.memberPost.findMany({
            where: {
              author: { userId: viewerUserId },
              // A day and a half covers "today" wherever the viewer is.
              createdAt: { gte: new Date(now.getTime() - 36 * 60 * 60 * 1000) },
              OR: today.flatMap((item) =>
                celebrated(item).map((id) => ({
                  content: { contains: `](${id})` },
                })),
              ),
            },
            select: { content: true },
          })
        : [];
    return items.map((item) => ({
      ...item,
      // A couple counts as wished when a post mentions either of them.
      wishedByMe:
        item.daysAway === 0 &&
        posts.some((post) =>
          celebrated(item).some((id) => post.content.includes(`](${id})`)),
        ),
    }));
  }

  async updateOwn(userId: string, dto: UpdateOwnMemberDto) {
    const data = this.updateData(dto);
    // Everyone gives a gender when they sign up. Afterwards only an admin can
    // change it. Older clients may still send "not specified": keep the current one.
    if (data.gender === MemberGender.UNSPECIFIED) delete data.gender;
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) {
      const firstName = dto.firstName?.trim();
      const lastName = dto.lastName?.trim();
      if (!firstName || !lastName)
        throw new BadRequestException(
          'First and last names are required to create a profile',
        );
      await this.prisma.$transaction(
        async (tx) => {
          await lockOwnerMemberships(tx);
          const record = await tx.member.upsert({
            where: { userId },
            create: { ...data, userId, firstName, lastName },
            update: {},
            select: { id: true },
          });
          await addOwnerToCommunities(tx, userId);
          await this.updateOwnFields(record.id, data, tx);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } else {
      await this.updateOwnFields(member.id, data);
    }
    return this.own(userId);
  }

  private async updateOwnFields(
    id: string,
    data: ReturnType<MemberService['updateData']>,
    client: Pick<Prisma.TransactionClient, 'member'> = this.prisma,
  ) {
    const checks: Prisma.MemberWhereInput[] = [];
    // Encrypted dates of birth can't be compared in the database: compare the saved one here.
    const sealed = (data as { encryptedDateOfBirth?: string | null })
      .encryptedDateOfBirth;
    if (sealed !== undefined) {
      const current = await client.member.findUnique({
        where: { id },
        select: { encryptedDateOfBirth: true },
      });
      const saved = openBirthDate(current?.encryptedDateOfBirth ?? null);
      if (saved) {
        const wanted = openBirthDate(sealed);
        if (wanted?.getTime() !== saved.getTime())
          throw new ConflictException(DATES_LOCKED);
        data = withoutBirthDate(data);
      } else {
        // A plaintext one still waiting to be encrypted counts as set, too.
        checks.push({ encryptedDateOfBirth: null, dateOfBirth: null });
      }
    }
    if (data.weddingDate !== undefined)
      checks.push({
        OR: [
          { weddingDate: null },
          ...(data.weddingDate ? [{ weddingDate: data.weddingDate }] : []),
        ],
      });
    // Gender, like the dates, is set once: after that only an admin can change it.
    if (data.gender !== undefined)
      checks.push({
        OR: [{ gender: MemberGender.UNSPECIFIED }, { gender: data.gender }],
      });
    const updated = await client.member.updateMany({
      where: { id, AND: checks },
      data,
    });
    if (!updated.count) throw new ConflictException(DATES_LOCKED);
    // A couple shares one wedding date: setting it fills it in for a spouse who hasn't.
    if (data.weddingDate)
      await client.member.updateMany({
        where: { spouseId: id, weddingDate: null },
        data: { weddingDate: data.weddingDate },
      });
  }

  /** An admin's correction to a wedding date applies to the couple. */
  private async shareWeddingDate(
    id: string,
    data: ReturnType<MemberService['updateData']>,
  ) {
    if (data.weddingDate === undefined) return;
    await this.prisma.member.updateMany({
      where: { spouseId: id },
      data: { weddingDate: data.weddingDate },
    });
  }

  async adminDates(id: string) {
    const member = await this.prisma.member.findUnique({
      where: { id },
      select: { encryptedDateOfBirth: true, weddingDate: true },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    return {
      dateOfBirth:
        openBirthDate(member.encryptedDateOfBirth)
          ?.toISOString()
          .slice(0, 10) ?? null,
      weddingDate: member.weddingDate?.toISOString().slice(0, 10) ?? null,
    };
  }

  async updateDates(id: string, dto: UpdateMemberDatesDto) {
    const data = this.updateData(dto);
    const updated = await this.prisma.member.updateMany({
      where: { id },
      data,
    });
    if (!updated.count) throw new NotFoundException('Member profile not found');
    await this.shareWeddingDate(id, data);
    return this.adminDates(id);
  }

  private updateData(dto: UpdateOwnMemberDto) {
    // ageVisible is no longer stored: every age band counts towards the statistics.
    const { dateOfBirth, weddingDate, ...rest } = dto;
    const { ageVisible: _ignored, ...fields } = rest as typeof rest & {
      ageVisible?: boolean;
    };
    void _ignored;
    const data = {
      ...fields,
      ...(dateOfBirth !== undefined
        ? sealBirthDate(ownDateOfBirth(dateOfBirth))
        : {}),
      ...(weddingDate !== undefined
        ? { weddingDate: parseDateOfBirth(weddingDate, 'Wedding date') }
        : {}),
    };
    for (const field of ['firstName', 'lastName'] as const) {
      if (data[field] !== undefined) {
        data[field] = data[field].trim();
        if (!data[field]) throw new BadRequestException('Name is required');
      }
    }
    return data;
  }

  async update(id: string, dto: UpdateMemberDto | UpdateOwnMemberDto) {
    const data = this.updateData(dto);
    const updated = await this.prisma.member.updateMany({
      where: { id },
      data,
    });
    if (!updated.count) throw new NotFoundException('Member profile not found');
    await this.shareWeddingDate(id, data);
    const member = await this.prisma.member.findUniqueOrThrow({
      where: { id },
      select: memberSelect,
    });
    return presentMember(member, true);
  }

  async setSuspension(id: string, isSuspended: boolean) {
    const member = await this.prisma.member.findUnique({
      where: { id },
      select: {
        userId: true,
        user: { select: { roles: { select: { name: true } } } },
      },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    if (isSuspended && member.user.roles.some((role) => role.name === 'admin'))
      throw new ForbiddenException('Admin accounts cannot be suspended here');
    const changed = await this.prisma.user.updateMany({
      where: {
        id: member.userId,
        isSuspended: !isSuspended,
        ...(isSuspended ? { roles: { none: { name: 'admin' } } } : {}),
      },
      data: { isSuspended, tokenVersion: { increment: 1 } },
    });
    if (isSuspended && !changed.count) {
      const current = await this.prisma.user.findUnique({
        where: { id: member.userId },
        select: { roles: { select: { name: true } } },
      });
      if (current?.roles.some((role) => role.name === 'admin'))
        throw new ForbiddenException('Admin accounts cannot be suspended here');
    }
    const updated = await this.prisma.member.findUniqueOrThrow({
      where: { id },
      select: memberSelect,
    });
    return presentMember(updated, true);
  }

  /**
   * Removes a member's account and personal details. The rows stay, scrubbed,
   * so what they posted remains and shows as written by a former member.
   * Returns their name for the audit log.
   */
  async remove(id: string, actorUserId: string) {
    return this.erase(id, actorUserId);
  }

  /** Lets members delete their own account, confirming with their password when they have one. */
  async removeOwn(userId: string, password?: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true, user: { select: { passwordHash: true } } },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    if (member.user.passwordHash) {
      const valid =
        !!password &&
        (await argon2
          .verify(member.user.passwordHash, password)
          .catch(() => false));
      if (!valid) throw new ForbiddenException('Incorrect password');
    }
    return this.erase(member.id, null);
  }

  private async erase(id: string, actorUserId: string | null) {
    return this.prisma.$transaction(async (tx) => {
      const member = await tx.member.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          firstName: true,
          lastName: true,
          user: {
            select: {
              deletedAt: true,
              isSuperAdmin: true,
              roles: { select: { name: true } },
            },
          },
          ledFellowships: { select: { id: true }, take: 1 },
        },
      });
      if (!member || member.user.deletedAt)
        throw new NotFoundException('Member profile not found');
      if (actorUserId && member.userId === actorUserId)
        throw new ForbiddenException('You cannot delete your own account');
      if (
        member.user.isSuperAdmin ||
        member.user.roles.some((role) => role.name === 'admin')
      )
        throw new ForbiddenException(
          'Admin accounts cannot be deleted here; remove their admin access first',
        );
      if (member.ledFellowships.length)
        throw new ConflictException(
          'This member leads a fellowship; choose a new leader first',
        );

      const where = { memberId: id };
      const userWhere = { userId: member.userId };
      // A department's leader link points at the membership being removed
      await tx.department.updateMany({
        where: { leaderMemberId: id },
        data: { leaderMemberId: null },
      });
      await Promise.all([
        tx.departmentMembership.deleteMany({ where }),
        tx.departmentJoinRequest.deleteMany({ where }),
        tx.groupMember.deleteMany({ where }),
        tx.groupJoinRequest.deleteMany({ where }),
        tx.fellowshipMembership.deleteMany({ where }),
        tx.fellowshipMembershipRequest.deleteMany({ where }),
        tx.feedReaction.deleteMany({ where }),
        tx.feedCommentReaction.deleteMany({ where }),
        tx.notification.deleteMany({ where: userWhere }),
        tx.notificationTypeMute.deleteMany({ where: userWhere }),
        tx.notificationFellowshipMute.deleteMany({ where: userWhere }),
        tx.prayerSupport.deleteMany({ where: userWhere }),
        tx.accountInvite.deleteMany({ where: userWhere }),
        tx.helpInterest.deleteMany({ where: userWhere }),
        tx.helpRequest.deleteMany({ where: userWhere }),
        tx.helpOffer.deleteMany({ where: { ownerUserId: member.userId } }),
      ]);
      await tx.group.updateMany({
        where: { leaderMemberId: id },
        data: { leaderMemberId: null },
      });
      // They're no longer anyone's spouse, and their spouse requests go.
      await tx.member.updateMany({
        where: { OR: [{ id }, { spouseId: id }] },
        data: { spouseId: null },
      });
      await tx.spouseRequest.deleteMany({
        where: { OR: [{ fromMemberId: id }, { toMemberId: id }] },
      });
      // A child record that pointed at this account goes back to being kept by the parents.
      await tx.child.updateMany({
        where: { memberId: id },
        data: { memberId: null },
      });
      await tx.member.update({
        where: { id },
        data: {
          firstName: 'Deactivated',
          lastName: 'account',
          phone: null,
          ageBand: null,
          ...sealBirthDate(null),
          weddingDate: null,
          calendarToken: null,
          ageVisible: false,
          celebrationsVisible: false,
          emailVisible: false,
          phoneVisible: false,
        },
      });
      await tx.user.update({
        where: { id: member.userId },
        data: {
          email: `deleted-${member.userId}@deleted.invalid`,
          passwordHash: null,
          googleSubject: null,
          isActive: false,
          isSuspended: false,
          deletedAt: new Date(),
          permissionProfiles: { set: [] },
          roles: { set: [] },
          tokenVersion: { increment: 1 },
        },
      });
      return `${member.firstName} ${member.lastName}`;
    });
  }
}
