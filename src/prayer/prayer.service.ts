import { hasRole } from '../auth/authenticated-request';
import {
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { prayerAccess, prayerDepartmentSlug } from './prayer-access';
import type {
  CreatePrayerRequestDto,
  ListPrayerRequestsDto,
} from './prayer.dto';
import { offsetResult, offsetWindow } from '../common/pagination';

@Injectable()
export class PrayerService {
  private readonly logger = new Logger(PrayerService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Signed-in members don't type their details: their profile name and email are used. */
  async create(
    dto: CreatePrayerRequestDto,
    user?: AuthenticatedUser,
  ): Promise<void> {
    // Bots fill in every field; people never see the hidden "website" field.
    if (dto.website) return;
    const name = user?.member
      ? `${user.member.firstName} ${user.member.lastName}`.trim()
      : (dto.name ?? null);
    const email = user ? user.email : (dto.email ?? null);
    try {
      await this.prisma.prayerRequest.create({
        data: {
          message: dto.message,
          name,
          email,
          isAnonymous: dto.isAnonymous === true || !name,
        },
      });
    } catch {
      this.logger.error('Failed to store a prayer request');
      throw new InternalServerErrorException();
    }
  }

  async access(user: AuthenticatedUser) {
    const isSuperAdmin = user.isSuperAdmin === true && hasRole(user, 'admin');
    const department = await this.prisma.department.findFirst({
      where: { slug: prayerDepartmentSlug(), archived: false },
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
    return prayerAccess({
      isSuperAdmin,
      isDepartmentMember: Boolean(department?.memberships.length),
      isDepartmentLeader:
        department?.leaderUserId === user.id ||
        department?.leader?.member.userId === user.id,
    });
  }

  private async requireAccess(user: AuthenticatedUser, manage = false) {
    const access = await this.access(user);
    if (!access.canView || (manage && !access.canManage))
      throw new ForbiddenException();
    return access;
  }

  async list(user: AuthenticatedUser, query: ListPrayerRequestsDto) {
    const access = await this.requireAccess(user);
    const rows = await this.prisma.prayerRequest.findMany({
      where: {
        // Per person: once you've prayed for a request it leaves your "Open" list.
        prayers:
          query.status === 'prayed'
            ? { some: { userId: user.id } }
            : { none: { userId: user.id } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...offsetWindow(query),
      select: {
        id: true,
        name: true,
        email: true,
        message: true,
        isAnonymous: true,
        createdAt: true,
        _count: { select: { prayers: true } },
        prayers: { where: { userId: user.id }, select: { userId: true } },
      },
    });
    const { items, nextOffset } = offsetResult(rows, query);
    return {
      access,
      items: items.map((row) => ({
        id: row.id,
        displayName: row.isAnonymous ? null : row.name,
        // The whole team can follow up, but never on an anonymous request: an email would identify them.
        email: row.isAnonymous ? null : row.email,
        message: row.message,
        createdAt: row.createdAt,
        prayedCount: row._count.prayers,
        prayedByMe: row.prayers.length > 0,
      })),
      nextOffset,
    };
  }

  async setPrayed(user: AuthenticatedUser, id: string, prayed: boolean) {
    await this.requireAccess(user);
    await this.ensureExists(id);
    if (prayed) {
      await this.prisma.prayerSupport.upsert({
        where: { requestId_userId: { requestId: id, userId: user.id } },
        create: { requestId: id, userId: user.id },
        update: {},
      });
    } else {
      await this.prisma.prayerSupport.deleteMany({
        where: { requestId: id, userId: user.id },
      });
    }
    const prayedCount = await this.prisma.prayerSupport.count({
      where: { requestId: id },
    });
    return { prayedCount, prayedByMe: prayed };
  }

  private async ensureExists(id: string) {
    const found = await this.prisma.prayerRequest.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!found) throw new NotFoundException('Prayer request not found');
  }
}
