import {
  ForbiddenException,
  Inject,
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

@Injectable()
export class PrayerService {
  private readonly logger = new Logger(PrayerService.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(dto: CreatePrayerRequestDto): Promise<void> {
    // Bots fill in every field; people never see the hidden "website" field.
    if (dto.website) return;
    try {
      await this.prisma.prayerRequest.create({
        data: {
          message: dto.message,
          name: dto.name ?? null,
          email: dto.email ?? null,
          isAnonymous: dto.isAnonymous === true || !dto.name,
        },
      });
    } catch {
      this.logger.error('Failed to store a prayer request');
      throw new InternalServerErrorException();
    }
  }

  async access(user: AuthenticatedUser) {
    const isSuperAdmin =
      user.isSuperAdmin === true && user.role.name === 'admin';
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
      where: { archivedAt: query.status === 'archived' ? { not: null } : null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: query.offset,
      take: query.limit + 1,
      select: {
        id: true,
        name: true,
        email: true,
        message: true,
        isAnonymous: true,
        archivedAt: true,
        createdAt: true,
        _count: { select: { prayers: true } },
        prayers: { where: { userId: user.id }, select: { userId: true } },
      },
    });
    return {
      access,
      items: rows.slice(0, query.limit).map((row) => ({
        id: row.id,
        displayName: row.isAnonymous ? null : row.name,
        email: access.canManage ? row.email : null,
        message: row.message,
        createdAt: row.createdAt,
        archivedAt: row.archivedAt,
        prayedCount: row._count.prayers,
        prayedByMe: row.prayers.length > 0,
      })),
      nextOffset: rows.length > query.limit ? query.offset + query.limit : null,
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

  async setArchived(user: AuthenticatedUser, id: string, archived: boolean) {
    await this.requireAccess(user, true);
    await this.ensureExists(id);
    const updated = await this.prisma.prayerRequest.update({
      where: { id },
      data: { archivedAt: archived ? new Date() : null },
      select: { archivedAt: true },
    });
    return { archivedAt: updated.archivedAt };
  }

  private async ensureExists(id: string) {
    const found = await this.prisma.prayerRequest.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!found) throw new NotFoundException('Prayer request not found');
  }
}
