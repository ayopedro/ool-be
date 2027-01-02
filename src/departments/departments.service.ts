import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  hasScope,
  type AuthenticatedUser,
  hasRole,
} from '../auth/authenticated-request';
import { PrismaService } from '../database/prisma.service';
import { hasTeamPermission } from '../teams/team-permissions';
import { NotificationsService } from '../notifications/notifications.service';
import { Prisma } from '../generated/prisma/client';
import { TeamPermission } from '../generated/prisma/enums';
import {
  addOwnersToCommunity,
  lockOwnerMemberships,
} from '../members/owner-memberships';
import { randomUUID } from 'node:crypto';
import type {
  CreateDepartmentDto,
  UpdateDepartmentDto,
} from './departments.dto';
import { adminsWithScope } from '../auth/active-user';
import { retryOnConflict } from '../database/retry-on-conflict';
import { memberName, type NamedMember } from '../members/member-name';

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
    select: {
      member: {
        select: {
          firstName: true,
          lastName: true,
          title: true,
          addressByTitle: true,
        },
      },
    },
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
    leader: { member: NamedMember } | null;
    leaderName: string;
  },
>(department: T) {
  const { leader, ...details } = department;
  return {
    ...details,
    leader: leader ? memberName(leader.member) : department.leaderName,
  };
}

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    private readonly notifications?: NotificationsService,
  ) {}

  async listEligibleLeaders() {
    const users = await this.prisma.user.findMany({
      where: {
        roles: { some: { name: 'admin' } },
        isActive: true,
        isSuspended: false,
      },
      select: {
        id: true,
        email: true,
        member: {
          select: {
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
          },
        },
      },
      orderBy: [{ email: 'asc' }, { id: 'asc' }],
    });
    return users.map(({ id, email, member }) => ({
      id,
      name: member ? memberName(member) : email,
    }));
  }

  listPublic() {
    return this.prisma.department.findMany({
      where: { archived: false },
      select: publicDepartmentFields,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async getPublic(slug: string) {
    const department = await this.prisma.department.findFirst({
      where: { slug, archived: false },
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
    if (
      !hasRole(user, 'admin') ||
      !hasScope(user, 'departments:manage-members')
    )
      return departments.map(presentDepartment);
    // Admins who approve requests see how many are waiting on each department.
    const waiting = await this.requestCounts(departments.map((row) => row.id));
    return departments.map((row) => ({
      ...presentDepartment(row),
      pendingRequests: waiting.get(row.id) ?? 0,
    }));
  }

  private async requestCounts(ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.prisma.departmentJoinRequest.groupBy({
      by: ['departmentId'],
      where: { departmentId: { in: ids } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.departmentId, row._count._all]));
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
            member: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                title: true,
                addressByTitle: true,
                photoUrl: true,
              },
            },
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

  /**
   * Makes one of the department's members its leader. Their account is linked so they get the
   * leader's permissions (wall, events, rota, requests). Only members can lead.
   */
  private async assignLeader(
    tx: Prisma.TransactionClient,
    departmentId: string,
    memberId: string,
  ) {
    const member = await tx.member.findFirst({
      where: {
        id: memberId,
        user: { isActive: true, isSuspended: false, deletedAt: null },
        departments: { some: { departmentId } },
      },
      select: {
        id: true,
        userId: true,
        firstName: true,
        lastName: true,
        title: true,
        addressByTitle: true,
      },
    });
    if (!member)
      throw new BadRequestException(
        'Only a member of the department can lead it. Add them to the department first.',
      );
    return {
      leaderMemberId: member.id,
      leaderUserId: member.userId,
      leaderName: memberName(member),
    };
  }

  async create(dto: CreateDepartmentDto) {
    try {
      return await retryOnConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            await lockOwnerMemberships(tx);
            const { leaderUserId, leaderMemberId, ...details } = dto;
            // Only members can lead, and a new department has none yet: the leader is chosen
            // from its members once they've been added.
            if (leaderUserId || leaderMemberId)
              throw new BadRequestException(
                'A new department has no members yet. Add members, then choose its leader from them.',
              );
            const department = await tx.department.create({
              data: {
                ...details,
                isPublic: true,
                leaderUserId: null,
                leaderName: '',
                id: randomUUID(),
              },
              select: departmentFields,
            });
            await addOwnersToCommunity(tx, 'department', department.id);
            return presentDepartment(department);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    } catch (error) {
      this.throwKnownError(error);
    }
  }

  async update(id: string, dto: UpdateDepartmentDto) {
    const department = await this.saveDepartment(id, dto);
    // Leading a department is serving in it, so a new leader who is a member becomes a worker.
    if (dto.leaderMemberId) await this.makeWorker(dto.leaderMemberId);
    return department;
  }

  private async saveDepartment(id: string, dto: UpdateDepartmentDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockDepartment(tx, id, true);
        // A new leader joins and gets the leader's permissions; no leader clears them both.
        const { leaderMemberId, ...details } = dto;
        const leader =
          leaderMemberId === undefined
            ? {}
            : leaderMemberId === null
              ? {
                  leaderMemberId: null,
                  leaderUserId: null,
                  leaderName: dto.leaderName ?? '',
                }
              : await this.assignLeader(tx, id, leaderMemberId);
        const department = await tx.department.update({
          where: { id },
          data: { ...details, isPublic: true, ...leader },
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

  async remove(id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockDepartment(tx, id, false);
      // The leader FK restricts deleting the membership rows being cascaded
      await tx.department.update({
        where: { id },
        data: { leaderMemberId: null },
      });
      const removed = await tx.department.delete({
        where: { id },
        select: { name: true },
      });
      return removed.name;
    });
  }

  async addMember(
    id: string,
    memberId: string,
    message?: { title: string; body: string },
  ) {
    let membership;
    let alreadyMember = false;
    try {
      membership = await this.prisma.$transaction(async (tx) => {
        await this.lockDepartment(tx, id, true);
        alreadyMember = Boolean(
          await tx.departmentMembership.findUnique({
            where: { departmentId_memberId: { departmentId: id, memberId } },
            select: { memberId: true },
          }),
        );
        await tx.departmentJoinRequest.deleteMany({
          where: { departmentId: id, memberId },
        });
        return tx.departmentMembership.upsert({
          where: { departmentId_memberId: { departmentId: id, memberId } },
          create: { departmentId: id, memberId },
          update: {},
        });
      });
    } catch (error) {
      this.throwKnownError(error);
    }
    await this.makeWorker(memberId);
    if (!alreadyMember && this.notifications) {
      const [department, member] = await Promise.all([
        this.prisma.department.findUnique({
          where: { id },
          select: { name: true },
        }),
        this.prisma.member.findUnique({
          where: { id: memberId },
          select: { userId: true },
        }),
      ]);
      if (department && member)
        await this.notifications.membership({
          recipientUserId: member.userId,
          title: message?.title ?? 'Added to a department',
          body:
            message?.body ??
            `You were added to ${department.name}. Say hello on the department wall.`,
          kind: 'DEPARTMENT',
          id,
        });
    }
    return membership;
  }

  async removeMember(id: string, memberId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockOwnerMemberships(tx);
        await this.lockDepartment(tx, id, true);
        const member = await tx.member.findUnique({
          where: { id: memberId },
          select: { user: { select: { isSuperAdmin: true } } },
        });
        if (member?.user.isSuperAdmin)
          throw new ForbiddenException(
            'The account owner cannot be removed from a department',
          );
        // Only members lead: removing the leader ends their leading it.
        await tx.department.updateMany({
          where: { id, leaderMemberId: memberId },
          data: { leaderMemberId: null, leaderUserId: null, leaderName: '' },
        });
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

  /** The member asking (or being asked about). */
  private async memberFor(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        title: true,
        addressByTitle: true,
      },
    });
    if (!member) throw new ForbiddenException('A member profile is required');
    return member;
  }

  /** The department's leader, or an admin who manages department members. */
  private async requireMemberManager(user: AuthenticatedUser, id: string) {
    const department = await this.prisma.department.findFirst({
      where: { id, archived: false },
      select: {
        id: true,
        name: true,
        leaderUserId: true,
        leader: { select: { member: { select: { userId: true } } } },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    const isLeader =
      department.leaderUserId === user.id ||
      department.leader?.member.userId === user.id;
    const isAdmin =
      hasRole(user, 'admin') && hasScope(user, 'departments:manage-members');
    if (
      !isLeader &&
      !isAdmin &&
      !(await this.helps(user, id, TeamPermission.REQUESTS))
    )
      throw new ForbiddenException();
    return department;
  }

  /** Whether the leader has handed this person a permission on the department. */
  private helps(
    user: AuthenticatedUser,
    id: string,
    permission: TeamPermission,
  ) {
    return hasTeamPermission(
      this.prisma,
      'department',
      id,
      user.id,
      permission,
    );
  }

  /** The department's leader, a member they've handed events to, or an admin who edits departments or manages events. */
  async requireEventManager(user: AuthenticatedUser, id: string) {
    const department = await this.prisma.department.findFirst({
      where: { id, archived: false },
      select: {
        id: true,
        leaderUserId: true,
        leader: { select: { member: { select: { userId: true } } } },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    const isLeader =
      department.leaderUserId === user.id ||
      department.leader?.member.userId === user.id;
    const isAdmin =
      hasRole(user, 'admin') &&
      (hasScope(user, 'departments:edit') || hasScope(user, 'events:write'));
    if (
      !isLeader &&
      !isAdmin &&
      !(await this.helps(user, id, TeamPermission.EVENTS))
    )
      throw new ForbiddenException();
    return department;
  }

  /** The department's leader, a member they've handed the rota to, or an admin who edits departments: they plan its rota. */
  async requireRosterManager(
    user: AuthenticatedUser,
    id: string,
    allowWorker = false,
  ) {
    const department = await this.prisma.department.findFirst({
      where: { id, archived: false },
      select: {
        id: true,
        leaderUserId: true,
        leader: { select: { member: { select: { userId: true } } } },
        memberships: {
          where: { member: { userId: user.id } },
          select: { memberId: true },
          take: 1,
        },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    const isLeader =
      department.leaderUserId === user.id ||
      department.leader?.member.userId === user.id;
    const isAdmin =
      hasRole(user, 'admin') && hasScope(user, 'departments:edit');
    const isWorkerMember =
      allowWorker &&
      hasRole(user, 'worker') &&
      department.memberships.length > 0;
    if (
      !isLeader &&
      !isAdmin &&
      !isWorkerMember &&
      !(await this.helps(user, id, TeamPermission.ROTA))
    )
      throw new ForbiddenException();
    return department;
  }

  /** Whether this person can see a department's events (its members, leader and admins). */
  async canSeeEvents(user: AuthenticatedUser, id: string) {
    if (hasRole(user, 'admin') && hasScope(user, 'departments:view'))
      return true;
    const department = await this.prisma.department.findFirst({
      where: {
        id,
        archived: false,
        OR: [
          { leaderUserId: user.id },
          { memberships: { some: { member: { userId: user.id } } } },
        ],
      },
      select: { id: true },
    });
    return Boolean(department);
  }

  /**
   * Any member can ask to join a department they serve in. The leader is told (or, when there's
   * no leader, the admins who manage departments). Being approved makes them a worker.
   */
  async requestToJoin(user: AuthenticatedUser, id: string) {
    const member = await this.memberFor(user.id);
    const department = await this.prisma.department.findFirst({
      where: { id, archived: false },
      select: {
        name: true,
        leaderUserId: true,
        leader: { select: { member: { select: { userId: true } } } },
        memberships: {
          where: { memberId: member.id },
          select: { memberId: true },
        },
      },
    });
    if (!department) throw new NotFoundException('Department not found');
    if (department.memberships.length)
      throw new ConflictException('You are already in this department');
    await this.prisma.departmentJoinRequest.upsert({
      where: {
        departmentId_memberId: { departmentId: id, memberId: member.id },
      },
      create: { departmentId: id, memberId: member.id },
      update: {},
    });
    // The leader and the admins who approve requests (the account owner among them), so a
    // request isn't missed when the leader is away.
    const leaderUserId =
      department.leader?.member.userId ?? department.leaderUserId;
    const recipients = new Set([
      ...(leaderUserId ? [leaderUserId] : []),
      ...(await this.departmentAdmins()),
    ]);
    for (const recipientUserId of recipients) {
      if (recipientUserId === user.id) continue;
      await this.notifications?.membership({
        recipientUserId,
        title: 'New request to join',
        body: `${memberName(member)} would like to join ${department.name}.`,
        kind: 'DEPARTMENT',
        id,
      });
    }
    return { departmentId: id, status: 'pending' as const };
  }

  /** Admins who can approve department requests: the account owner and member managers. */
  private async departmentAdmins() {
    const users = await this.prisma.user.findMany({
      where: adminsWithScope('departments:manage-members'),
      select: { id: true },
      take: 20,
    });
    return users.map((row) => row.id);
  }

  async cancelRequest(user: AuthenticatedUser, id: string) {
    const member = await this.memberFor(user.id);
    await this.prisma.departmentJoinRequest.deleteMany({
      where: { departmentId: id, memberId: member.id },
    });
    return { departmentId: id, status: 'none' as const };
  }

  /** Departments the member has asked to join, newest first. */
  async myRequests(user: AuthenticatedUser) {
    const member = await this.prisma.member.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (!member) return [];
    const requests = await this.prisma.departmentJoinRequest.findMany({
      where: { memberId: member.id, department: { archived: false } },
      orderBy: { createdAt: 'desc' },
      select: {
        createdAt: true,
        department: {
          select: {
            id: true,
            slug: true,
            name: true,
            tagline: true,
            image: true,
            hue: true,
          },
        },
      },
    });
    return requests;
  }

  async requests(user: AuthenticatedUser, id: string) {
    await this.requireMemberManager(user, id);
    return this.prisma.departmentJoinRequest.findMany({
      where: { departmentId: id },
      orderBy: { createdAt: 'asc' },
      select: {
        createdAt: true,
        member: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
            photoUrl: true,
          },
        },
      },
    });
  }

  async approveRequest(user: AuthenticatedUser, id: string, memberId: string) {
    const department = await this.requireMemberManager(user, id);
    const removed = await this.prisma.departmentJoinRequest.deleteMany({
      where: { departmentId: id, memberId },
    });
    if (!removed.count) throw new NotFoundException('Request not found');
    const membership = await this.addMember(id, memberId, {
      title: 'Join request approved',
      body: `You're now part of ${department.name}. Say hello on the department wall.`,
    });
    return membership;
  }

  /**
   * Serving in a department makes a member a worker, whether their request was approved, an
   * admin added them or they were made its leader. Everyone has exactly one account type, so
   * worker replaces member, and admins and owners stay as they are.
   */
  private async makeWorker(memberId: string) {
    const member = await this.prisma.member.findUnique({
      where: { id: memberId },
      select: {
        userId: true,
        user: {
          select: { isSuperAdmin: true, roles: { select: { name: true } } },
        },
      },
    });
    if (
      !member ||
      member.user.isSuperAdmin ||
      member.user.roles.some(
        (role) => role.name === 'worker' || role.name === 'admin',
      )
    )
      return;
    await this.prisma.user.update({
      where: { id: member.userId },
      data: { roles: { set: [{ name: 'worker' }] } },
    });
  }

  async declineRequest(user: AuthenticatedUser, id: string, memberId: string) {
    const department = await this.requireMemberManager(user, id);
    const removed = await this.prisma.departmentJoinRequest.deleteMany({
      where: { departmentId: id, memberId },
    });
    if (!removed.count) throw new NotFoundException('Request not found');
    const member = await this.prisma.member.findUnique({
      where: { id: memberId },
      select: { userId: true },
    });
    if (member)
      await this.notifications?.membership({
        recipientUserId: member.userId,
        title: 'Join request declined',
        body: `Your request to join ${department.name} wasn't accepted this time.`,
        kind: 'DEPARTMENT',
        id,
      });
    return { departmentId: id, memberId };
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
