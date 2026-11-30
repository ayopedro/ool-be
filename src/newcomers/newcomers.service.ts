import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationType, Prisma } from '../generated/prisma/client';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { AccountInvitesService } from './account-invites.service';
import type {
  NewcomerDetailsDto,
  NewcomerQueryDto,
  PublicNewcomerDto,
  UpdateNewcomerDto,
} from './newcomers.dto';

export const NEWCOMERS_SCOPE = 'newcomers:manage';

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
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AccountInvitesService)
    private readonly invites: AccountInvitesService,
  ) {}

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
    const record = await this.prisma.newcomer.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email?.toLowerCase() ?? null,
        phone: dto.phone ?? null,
        area: dto.area ?? null,
        heardFrom: dto.heardFrom ?? null,
        interests: [...new Set(dto.interests ?? [])],
        prayerRequest: dto.prayerRequest ?? null,
        message: dto.message ?? null,
        wantsVisit: dto.wantsVisit ?? false,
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
    // Prayer requests also go to the intercessors' prayer wall.
    if (dto.prayerRequest)
      await this.prisma.prayerRequest
        .create({
          data: {
            message: dto.prayerRequest,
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
    let account: 'invited' | 'existing' | null = null;
    if (dto.createAccount && record.email) {
      const result = await this.invites.inviteOrLink({
        email: record.email,
        firstName: record.firstName,
        lastName: record.lastName,
        phone: record.phone,
      });
      account = result.status;
      await this.prisma.newcomer.update({
        where: { id: record.id },
        data: {
          userId: result.userId,
          invitedAt: result.status === 'invited' ? new Date() : null,
        },
      });
    }
    await this.notifyTeam(record, source);
    return { id: record.id, account };
  }

  /** Tells everyone who follows up new members. Never throws. */
  private async notifyTeam(
    record: { id: string; firstName: string; lastName: string },
    source: 'website' | 'team',
  ) {
    const type = NotificationType.NEWCOMER;
    try {
      const team = await this.prisma.user.findMany({
        where: {
          isActive: true,
          isSuspended: false,
          role: { name: 'admin' },
          notificationTypeMutes: { none: { type } },
          OR: [
            { isSuperAdmin: true },
            {
              permissionProfile: {
                scopes: { some: { name: NEWCOMERS_SCOPE } },
              },
            },
          ],
        },
        select: { id: true },
      });
      if (!team.length) return;
      await this.prisma.notification.createMany({
        data: team.map(({ id }) => ({
          userId: id,
          type,
          title: 'New member to follow up',
          body: `${record.firstName} ${record.lastName} ${source === 'website' ? 'filled in the new members form' : 'was added by the team'}.`,
          targetKind: 'NEWCOMER' as const,
          targetId: record.id,
        })),
        skipDuplicates: true,
      });
    } catch (error) {
      this.logger.error(
        `Failed to notify the follow-up team: ${error instanceof Error ? error.message : String(error)}`,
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
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: listSelect,
      }),
      this.prisma.newcomer.count({ where }),
      this.prisma.newcomer.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      data: rows.map(present),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.ceil(total / query.pageSize),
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
        where: {
          id: dto.assignedToUserId,
          isActive: true,
          role: { name: 'admin' },
        },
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
      where: {
        isActive: true,
        isSuspended: false,
        role: { name: 'admin' },
        OR: [
          { isSuperAdmin: true },
          {
            permissionProfile: { scopes: { some: { name: NEWCOMERS_SCOPE } } },
          },
        ],
      },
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
