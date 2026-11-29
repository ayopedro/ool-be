import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  hasScope,
  type AuthenticatedUser,
} from '../auth/authenticated-request';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { randomUUID } from 'node:crypto';
import type {
  CreateDepartmentDto,
  UpdateDepartmentDto,
} from './departments.dto';

const departmentFields = {
  id: true,
  slug: true,
  name: true,
  tagline: true,
  description: true,
  leaderName: true,
  leaderMemberId: true,
  leaderUserId: true,
  activities: true,
  image: true,
  hue: true,
  isPublic: true,
  archived: true,
  leader: {
    select: { member: { select: { firstName: true, lastName: true } } },
  },
} as const;

const publicDepartmentFields = {
  id: true,
  slug: true,
  name: true,
  tagline: true,
  description: true,
  leaderName: true,
  activities: true,
  image: true,
  hue: true,
} as const;

function presentDepartment<
  T extends {
    leader: { member: { firstName: string; lastName: string } } | null;
    leaderName: string;
  },
>(department: T) {
  const { leader, ...details } = department;
  return {
    ...details,
    leader: leader
      ? `${leader.member.firstName} ${leader.member.lastName}`
      : department.leaderName,
  };
}

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async listEligibleLeaders() {
    const users = await this.prisma.user.findMany({
      where: { role: { name: 'admin' }, isActive: true, isSuspended: false },
      select: {
        id: true,
        email: true,
        member: { select: { firstName: true, lastName: true } },
      },
      orderBy: [{ email: 'asc' }, { id: 'asc' }],
    });
    return users.map(({ id, email, member }) => ({
      id,
      name: member ? `${member.firstName} ${member.lastName}` : email,
    }));
  }

  listPublic() {
    return this.prisma.department.findMany({
      where: { isPublic: true, archived: false },
      select: publicDepartmentFields,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async getPublic(slug: string) {
    const department = await this.prisma.department.findFirst({
      where: { slug, isPublic: true, archived: false },
      select: publicDepartmentFields,
    });
    if (!department) throw new NotFoundException('Department not found');
    return department;
  }

  private canViewAll(user: AuthenticatedUser) {
    return hasScope(user, 'departments:view');
  }

  async list(user: AuthenticatedUser, archived: boolean) {
    const canViewAll = this.canViewAll(user);
    if (archived && !canViewAll) throw new ForbiddenException();
    const departments = await this.prisma.department.findMany({
      where: {
        archived,
        ...(!canViewAll && {
          memberships: { some: { member: { userId: user.id } } },
        }),
      },
      select: departmentFields,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return departments.map(presentDepartment);
  }

  async mine(user: AuthenticatedUser) {
    const departments = await this.prisma.department.findMany({
      where: {
        archived: false,
        OR: [
          { memberships: { some: { member: { userId: user.id } } } },
          { leaderUserId: user.id },
        ],
      },
      select: departmentFields,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return departments.map(presentDepartment);
  }

  async get(
    user: AuthenticatedUser,
    selector: { id: string } | { slug: string },
  ) {
    const canViewAll = this.canViewAll(user);
    const department = await this.prisma.department.findFirst({
      where: {
        ...selector,
        ...(!canViewAll && {
          archived: false,
          memberships: { some: { member: { userId: user.id } } },
        }),
      },
      select: {
        ...departmentFields,
        memberships: {
          select: {
            member: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { memberId: 'asc' },
        },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    const { memberships, ...details } = department;
    return {
      ...presentDepartment(details),
      members: memberships.map(({ member }) => member),
    };
  }

  async create(dto: CreateDepartmentDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { leaderUserId, ...details } = dto;
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${leaderUserId} FOR UPDATE`;
        const user = await tx.user.findFirst({
          where: {
            id: leaderUserId,
            role: { name: 'admin' },
            isActive: true,
            isSuspended: false,
          },
          select: { member: { select: { firstName: true, lastName: true } } },
        });
        if (!user)
          throw new BadRequestException('Leader must be an active admin user');
        const leaderName = user.member
          ? `${user.member.firstName} ${user.member.lastName}`
          : 'Department leader';
        const department = await tx.department.create({
          data: { ...details, leaderUserId, leaderName, id: randomUUID() },
          select: departmentFields,
        });
        return presentDepartment(department);
      });
    } catch (error) {
      this.throwKnownError(error);
    }
  }

  async update(id: string, dto: UpdateDepartmentDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockDepartment(tx, id, true);
        const department = await tx.department.update({
          where: { id },
          data: {
            ...dto,
            ...(dto.leaderMemberId !== undefined && { leaderUserId: null }),
          },
          select: departmentFields,
        });
        return presentDepartment(department);
      });
    } catch (error) {
      this.throwKnownError(error);
    }
  }

  async setArchived(id: string, archived: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockDepartment(tx, id, false);
      const department = await tx.department.update({
        where: { id },
        data: { archived },
        select: departmentFields,
      });
      return presentDepartment(department);
    });
  }

  async addMember(id: string, memberId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockDepartment(tx, id, true);
        return tx.departmentMembership.upsert({
          where: { departmentId_memberId: { departmentId: id, memberId } },
          create: { departmentId: id, memberId },
          update: {},
        });
      });
    } catch (error) {
      this.throwKnownError(error);
    }
  }

  async removeMember(id: string, memberId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockDepartment(tx, id, true);
        const membership = await tx.departmentMembership.deleteMany({
          where: { departmentId: id, memberId },
        });
        if (!membership.count)
          throw new NotFoundException('Membership not found');
        return { departmentId: id, memberId };
      });
    } catch (error) {
      this.throwKnownError(error);
    }
  }

  private async lockDepartment(
    tx: Prisma.TransactionClient,
    id: string,
    activeOnly: boolean,
  ) {
    const rows = await tx.$queryRaw<{ archived: boolean }[]>`
      SELECT "archived" FROM "departments" WHERE "id" = ${id} FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Department not found');
    if (activeOnly && rows[0].archived)
      throw new ConflictException('Restore the department before changing it');
  }

  private throwKnownError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002')
        throw new ConflictException('Department slug already exists');
      if (error.code === 'P2003')
        throw new ConflictException(
          'Member does not exist or is the department leader; a linked leader must be a department member',
        );
    }
    throw error;
  }
}
