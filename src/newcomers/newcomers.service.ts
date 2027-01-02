import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationType, Prisma } from '../generated/prisma/client';
import {
  isAdminWith,
  type AuthenticatedUser,
} from '../auth/authenticated-request';
import { AccountInvitesService } from './account-invites.service';
import { normalizePhoneNumber } from '../members/phone-number';

/** A phone number in one comparable form, however it was typed. */
function phoneKey(phone: string) {
  const normalised = normalizePhoneNumber(phone);
  if (normalised) return normalised;
  // Numbers the library can't check (e.g. reserved ranges) are compared as UK numbers.
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('44')) return `+${digits}`;
  if (digits.startsWith('0')) return `+44${digits.slice(1)}`;
  return digits;
}
import type {
  NewcomerDetailsDto,
  NewcomerQueryDto,
  PublicNewcomerDto,
  UpdateNewcomerDto,
} from './newcomers.dto';
import { errorMessage } from '../common/errors';
import { pageResult, pageWindow } from '../common/pagination';
import {
  NEWCOMERS_SCOPE,
  followUpDepartmentSlug,
  followUpTeam,
  newcomersAccess,
} from './newcomers-access';

export { NEWCOMERS_SCOPE };

const listSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  area: true,
  interests: true,
  wantsVisit: true,
  status: true,
  source: true,
  userId: true,
  invitedAt: true,
  createdAt: true,
  assignedTo: {
    select: {
      id: true,
      member: { select: { firstName: true, lastName: true } },
    },
  },
  _count: { select: { notes: true } },
} satisfies Prisma.NewcomerSelect;

type ListRecord = Prisma.NewcomerGetPayload<{ select: typeof listSelect }>;

function present(record: ListRecord) {
  const { assignedTo, _count, ...rest } = record;
  return {
    ...rest,
    name: `${record.firstName} ${record.lastName}`.trim(),
    assignedTo: assignedTo
      ? {
          id: assignedTo.id,
          name: assignedTo.member
            ? `${assignedTo.member.firstName} ${assignedTo.member.lastName}`.trim()
            : 'Team member',
        }
      : null,
    noteCount: _count.notes,
  };
}

@Injectable()
export class NewcomersService {
  private readonly logger = new Logger(NewcomersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly invites: AccountInvitesService,
  ) {}

  /** Whether this person follows up new members: an admin with the scope, or in the Follow-Up department. */
  async access(user: AuthenticatedUser) {
    if (isAdminWith(user, NEWCOMERS_SCOPE))
      return newcomersAccess({
        isAdminWithScope: true,
        isDepartmentMember: false,
        isDepartmentLeader: false,
      });
    const department = await this.prisma.department.findFirst({
      where: { slug: followUpDepartmentSlug(), archived: false },
      select: {
        leaderUserId: true,
        leader: { select: { member: { select: { userId: true } } } },
        memberships: {
          where: { member: { userId: user.id } },
          select: { memberId: true },
          take: 1,
        },
      },
    });
    return newcomersAccess({
      isAdminWithScope: false,
      isDepartmentMember: Boolean(department?.memberships.length),
      isDepartmentLeader:
        department?.leaderUserId === user.id ||
        department?.leader?.member.userId === user.id,
    });
  }

  async requireAccess(user: AuthenticatedUser) {
    const access = await this.access(user);
    if (!access.canView) throw new ForbiddenException();
    return access;
  }

  /** Someone new tells us about themselves on the website. */
  async submit(dto: PublicNewcomerDto, user?: AuthenticatedUser) {
    // Bots fill in every field; people never see the hidden "website" field.
    if (dto.website) return { status: 'received' as const };
    if (!dto.consent)
      throw new BadRequestException(
        'Please agree to us keeping your details so we can follow up',
      );
    const created = await this.create(dto, 'website', user?.id);
    return { status: 'received' as const, account: created.account };
  }

  /** The follow-up team adds someone, e.g. from a welcome card on Sunday. */
  async add(dto: NewcomerDetailsDto, user: AuthenticatedUser) {
    const created = await this.create(dto, 'team', user.id);
    return { ...(await this.get(created.id)), account: created.account };
  }

  /** Finds someone already on the list with the same email address or phone number. */
  private async findExisting(email: string | null, phone: string | null) {
    const key = phone ? phoneKey(phone) : null;
    const or: Prisma.NewcomerWhereInput[] = [];
    if (email) or.push({ email: { equals: email, mode: 'insensitive' } });
    // Phone numbers are typed in many ways, so they're compared once normalised.
    if (key) or.push({ phone: { not: null } });
    if (!or.length) return null;
    const candidates = await this.prisma.newcomer.findMany({
      where: { OR: or },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        area: true,
        heardFrom: true,
        interests: true,
        wantsVisit: true,
        userId: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    return (
      candidates.find(
        (item) =>
          (email && item.email?.toLowerCase() === email) ||
          (key && item.phone && phoneKey(item.phone) === key),
      ) ?? null
    );
  }

  private async create(
    dto: NewcomerDetailsDto,
    source: 'website' | 'team',
    createdByUserId?: string,
  ) {
    if (!dto.email && !dto.phone)
      throw new BadRequestException('Add an email address or phone number');
    if (dto.createAccount && !dto.email)
      throw new BadRequestException(
        'An email address is needed to create an account',
      );
    const email = dto.email?.toLowerCase() ?? null;
    const existing = await this.findExisting(email, dto.phone ?? null);
    if (existing) {
      if (source === 'team') {
        const added = new Intl.DateTimeFormat('en-GB', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'Europe/London',
        }).format(existing.createdAt);
        throw new ConflictException({
          message: `${existing.firstName} ${existing.lastName} is already on the list (added ${added}). Open their record to update it.`,
          newcomerId: existing.id,
        });
      }
      return this.repeatVisit(existing, dto);
    }
    const record = await this.prisma.newcomer.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email,
        phone: dto.phone ?? null,
        area: dto.area ?? null,
        heardFrom: dto.heardFrom ?? null,
        interests: [...new Set(dto.interests ?? [])],
        prayerRequest: dto.prayerRequest ?? null,
        message: dto.message ?? null,
        wantsVisit: dto.wantsVisit ?? false,
        consentedAt: dto.consent ? new Date() : null,
        source,
        createdByUserId: createdByUserId ?? null,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
      },
    });
    await this.sharePrayerRequest(record, dto.prayerRequest);
    const account = await this.maybeInvite(record, dto.createAccount);
    await this.notifyTeam(record, source);
    return { id: record.id, account };
  }

  /**
   * Someone already on the list fills in the form again: their record is brought up to date
   * rather than duplicated, and the team is told.
   */
  private async repeatVisit(
    existing: NonNullable<
      Awaited<ReturnType<NewcomersService['findExisting']>>
    >,
    dto: NewcomerDetailsDto,
  ) {
    const record = await this.prisma.newcomer.update({
      where: { id: existing.id },
      data: {
        email: existing.email ?? dto.email?.toLowerCase() ?? null,
        phone: existing.phone ?? dto.phone ?? null,
        area: existing.area ?? dto.area ?? null,
        heardFrom: existing.heardFrom ?? dto.heardFrom ?? null,
        interests: [
          ...new Set([...existing.interests, ...(dto.interests ?? [])]),
        ],
        wantsVisit: existing.wantsVisit || (dto.wantsVisit ?? false),
        ...(dto.consent ? { consentedAt: new Date() } : {}),
        notes: {
          create: {
            authorName: 'New members form',
            body: [
              'Filled in the new members form again.',
              dto.message ? `Message: ${dto.message}` : null,
              dto.prayerRequest
                ? 'Shared a prayer request, passed to the Intercessors.'
                : null,
            ]
              .filter(Boolean)
              .join('\n\n'),
          },
        },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
      },
    });
    await this.sharePrayerRequest(record, dto.prayerRequest);
    const account = existing.userId
      ? null
      : await this.maybeInvite(record, dto.createAccount);
    await this.notifyTeam(record, 'again');
    return { id: record.id, account };
  }

  /** Prayer requests also go to the intercessors' prayer wall. Never throws. */
  private async sharePrayerRequest(
    record: { firstName: string; lastName: string; email: string | null },
    prayerRequest: string | null | undefined,
  ) {
    if (!prayerRequest) return;
    await this.prisma.prayerRequest
      .create({
        data: {
          message: prayerRequest,
          name: `${record.firstName} ${record.lastName}`.trim(),
          email: record.email,
          isAnonymous: false,
        },
      })
      .catch(() =>
        this.logger.error(
          'Failed to pass a new member’s prayer request to the intercessors',
        ),
      );
  }

  private async maybeInvite(
    record: {
      id: string;
      firstName: string;
      lastName: string;
      email: string | null;
      phone: string | null;
    },
    createAccount: boolean | undefined,
  ): Promise<'invited' | 'existing' | null> {
    if (!createAccount || !record.email) return null;
    const result = await this.invites.inviteOrLink({
      email: record.email,
      firstName: record.firstName,
      lastName: record.lastName,
      phone: record.phone,
    });
    await this.prisma.newcomer.update({
      where: { id: record.id },
      data: {
        userId: result.userId,
        invitedAt: result.status === 'invited' ? new Date() : null,
      },
    });
    return result.status;
  }

  /** Tells everyone who follows up new members, the Follow-Up department included. Never throws. */
  private async notifyTeam(
    record: { id: string; firstName: string; lastName: string },
    source: 'website' | 'team' | 'again',
  ) {
    const type = NotificationType.NEWCOMER;
    try {
      const team = await this.prisma.user.findMany({
        where: {
          ...followUpTeam(),
          notificationsPaused: false,
          notificationTypeMutes: { none: { type } },
        },
        select: { id: true },
      });
      if (!team.length) return;
      // A repeat visit replaces the earlier notice, so it shows as new.
      if (source === 'again')
        await this.prisma.notification.deleteMany({
          where: { type, targetId: record.id },
        });
      await this.prisma.notification.createMany({
        data: team.map(({ id }) => ({
          userId: id,
          type,
          title: 'New member to follow up',
          body: `${record.firstName} ${record.lastName} ${source === 'website' ? 'filled in the new members form' : source === 'again' ? 'filled in the new members form again' : 'was added by the team'}.`,
          targetKind: 'NEWCOMER' as const,
          targetId: record.id,
        })),
        skipDuplicates: true,
      });
    } catch (error) {
      this.logger.error(
        `Failed to notify the follow-up team: ${errorMessage(error)}`,
      );
    }
  }

  async list(query: NewcomerQueryDto, user: AuthenticatedUser) {
    const term = query.search?.trim();
    const where: Prisma.NewcomerWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.mine ? { assignedToUserId: user.id } : {}),
      ...(term
        ? {
            OR: [
              { firstName: { contains: term, mode: 'insensitive' } },
              { lastName: { contains: term, mode: 'insensitive' } },
              { email: { contains: term, mode: 'insensitive' } },
              { phone: { contains: term } },
              { area: { contains: term, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total, counts] = await Promise.all([
      this.prisma.newcomer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageWindow(query),
        select: listSelect,
      }),
      this.prisma.newcomer.count({ where }),
      this.prisma.newcomer.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      ...pageResult(rows.map(present), total, query),
      statusCounts: Object.fromEntries(
        counts.map((row) => [row.status, row._count._all]),
      ),
    };
  }

  async get(id: string) {
    const record = await this.prisma.newcomer.findUnique({
      where: { id },
      select: {
        ...listSelect,
        heardFrom: true,
        prayerRequest: true,
        message: true,
        notes: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, authorName: true, body: true, createdAt: true },
        },
      },
    });
    if (!record) throw new NotFoundException('New member not found');
    const { notes, heardFrom, prayerRequest, message, ...rest } = record;
    return { ...present(rest), heardFrom, prayerRequest, message, notes };
  }

  async update(id: string, dto: UpdateNewcomerDto) {
    if (dto.assignedToUserId) {
      const assignee = await this.prisma.user.findFirst({
        where: { id: dto.assignedToUserId, ...followUpTeam() },
        select: { id: true },
      });
      if (!assignee)
        throw new BadRequestException('Choose someone on the team');
    }
    const updated = await this.prisma.newcomer.updateMany({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.assignedToUserId !== undefined
          ? { assignedToUserId: dto.assignedToUserId }
          : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.email !== undefined
          ? { email: dto.email?.toLowerCase() ?? null }
          : {}),
      },
    });
    if (!updated.count) throw new NotFoundException('New member not found');
    return this.get(id);
  }

  async addNote(id: string, body: string, user: AuthenticatedUser) {
    const author = await this.prisma.member.findUnique({
      where: { userId: user.id },
      select: { firstName: true, lastName: true },
    });
    const exists = await this.prisma.newcomer.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException('New member not found');
    await this.prisma.newcomerNote.create({
      data: {
        newcomerId: id,
        authorUserId: user.id,
        authorName: author
          ? `${author.firstName} ${author.lastName}`.trim()
          : user.email,
        body,
      },
    });
    return this.get(id);
  }

  /** Creates their account (or sends a fresh link) and emails the invitation. */
  async invite(id: string) {
    const record = await this.prisma.newcomer.findUnique({
      where: { id },
      select: { email: true, firstName: true, lastName: true, phone: true },
    });
    if (!record) throw new NotFoundException('New member not found');
    if (!record.email)
      throw new BadRequestException('Add their email address first');
    const result = await this.invites.inviteOrLink({
      ...record,
      email: record.email,
    });
    await this.prisma.newcomer.update({
      where: { id },
      data: {
        userId: result.userId,
        ...(result.status === 'invited' ? { invitedAt: new Date() } : {}),
      },
    });
    return { ...(await this.get(id)), account: result.status };
  }

  /**
   * How the church is doing at welcoming people: arrivals per month, progress through follow-up,
   * how people heard about us and what they're interested in.
   */
  async insights(now = new Date()) {
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1),
    );
    const [statuses, recent, heard, all, withAccounts, wantVisits] =
      await Promise.all([
        this.prisma.newcomer.groupBy({
          by: ['status'],
          _count: { _all: true },
        }),
        this.prisma.newcomer.findMany({
          where: { createdAt: { gte: start } },
          select: { createdAt: true, status: true, source: true },
        }),
        this.prisma.newcomer.groupBy({
          by: ['heardFrom'],
          where: { heardFrom: { not: null } },
          _count: { _all: true },
        }),
        this.prisma.newcomer.findMany({ select: { interests: true } }),
        this.prisma.newcomer.count({ where: { userId: { not: null } } }),
        this.prisma.newcomer.count({
          where: { wantsVisit: true, status: 'NEW' },
        }),
      ]);
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(
        Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index, 1),
      );
      return { month: date.toISOString().slice(0, 7), arrived: 0, joined: 0 };
    });
    for (const item of recent) {
      const entry = months.find(
        (month) => month.month === item.createdAt.toISOString().slice(0, 7),
      );
      if (!entry) continue;
      entry.arrived += 1;
      if (item.status === 'JOINED') entry.joined += 1;
    }
    const byStatus = Object.fromEntries(
      statuses.map((row) => [row.status, row._count._all]),
    ) as Partial<Record<string, number>>;
    const total = statuses.reduce((sum, row) => sum + row._count._all, 0);
    const interests = new Map<string, number>();
    for (const item of all)
      for (const interest of item.interests)
        interests.set(interest, (interests.get(interest) ?? 0) + 1);
    const contacted = total - (byStatus.NEW ?? 0);
    return {
      total,
      byStatus,
      // Share of people who've been contacted, and who went on to join.
      contactedRate: total ? contacted / total : 0,
      joinedRate: total ? (byStatus.JOINED ?? 0) / total : 0,
      withAccounts,
      waitingForVisit: wantVisits,
      fromWebsite: recent.filter((item) => item.source === 'website').length,
      months,
      heardFrom: heard
        .map((row) => ({
          label: row.heardFrom as string,
          count: row._count._all,
        }))
        .sort((a, b) => b.count - a.count),
      interests: [...interests.entries()]
        .map(([interest, count]) => ({ interest, count }))
        .sort((a, b) => b.count - a.count),
    };
  }

  /** People who can be given someone to follow up. */
  async team() {
    const users = await this.prisma.user.findMany({
      where: followUpTeam(),
      select: {
        id: true,
        email: true,
        member: { select: { firstName: true, lastName: true } },
      },
    });
    return users
      .map((user) => ({
        id: user.id,
        name: user.member
          ? `${user.member.firstName} ${user.member.lastName}`.trim()
          : user.email,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
