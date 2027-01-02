import {
  ConflictException,
  BadRequestException,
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
import type { CreateGroupDto, UpdateGroupDto } from './groups.dto';
import { visibleGroups } from './group-visibility';
import {
  addOwnersToCommunity,
  lockOwnerMemberships,
} from '../members/owner-memberships';
import { adminsWithScope } from '../auth/active-user';
import { retryOnConflict } from '../database/retry-on-conflict';
import { memberName } from '../members/member-name';

@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    private readonly notifications?: NotificationsService,
  ) {}

  private async notifyMember(
    groupId: string,
    memberId: string,
    title: string,
    body: string,
  ) {
    if (!this.notifications) return;
    const [group, member] = await Promise.all([
      this.prisma.group.findUnique({
        where: { id: groupId },
        select: { name: true },
      }),
      this.prisma.member.findUnique({
        where: { id: memberId },
        select: { userId: true },
      }),
    ]);
    if (!group || !member) return;
    await this.notifications.membership({
      recipientUserId: member.userId,
      title,
      body: body.replace('{name}', group.name),
      kind: 'GROUP',
      id: groupId,
    });
  }

  async list(user?: AuthenticatedUser) {
    const groups = await this.prisma.group.findMany({
      where: { archivedAt: null, ...visibleGroups(user) },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    if (
      !user ||
      !hasRole(user, 'admin') ||
      !hasScope(user, 'groups:members:write')
    )
      return groups;
    // Admins who approve requests see how many are waiting on each group.
    const rows = await this.prisma.groupJoinRequest.groupBy({
      by: ['groupId'],
      where: { groupId: { in: groups.map((group) => group.id) } },
      _count: { _all: true },
    });
    const waiting = new Map(rows.map((row) => [row.groupId, row._count._all]));
    return groups.map((group) => ({
      ...group,
      pendingRequests: waiting.get(group.id) ?? 0,
    }));
  }

  async get(id: string, user?: AuthenticatedUser) {
    const group = await this.prisma.group.findFirst({
      where: {
        AND: [{ OR: [{ id }, { slug: id }] }, visibleGroups(user)],
        archivedAt: null,
      },
    });
    if (!group) throw new NotFoundException('Group not found');
    return group;
  }

  create(dto: CreateGroupDto) {
    const data = {
      ...dto,
      leader: dto.leader ?? '',
      activities: dto.activities ?? '',
    };
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await lockOwnerMemberships(tx);
          const group = await tx.group.create({
            data: data.isPrivate ? { ...data, access: 'closed' } : data,
          });
          await addOwnersToCommunity(tx, 'group', group.id);
          return group;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  /**
   * Recognitions naming a private group are hidden. One naming several groups only shows
   * again once none of them is private.
   */
  private async hideRecognitions(
    tx: Prisma.TransactionClient,
    groupId: string,
    isPrivate: boolean,
  ) {
    const naming = { some: { type: 'GROUP' as const, recipientId: groupId } };
    if (isPrivate)
      return tx.recognition.updateMany({
        where: { recipients: naming },
        data: { hiddenForPrivateGroup: true },
      });
    const stillPrivate = await tx.group.findMany({
      where: { isPrivate: true, id: { not: groupId } },
      select: { id: true },
    });
    return tx.recognition.updateMany({
      where: {
        recipients: naming,
        NOT: {
          recipients: {
            some: {
              type: 'GROUP',
              recipientId: { in: stillPrivate.map(({ id }) => id) },
            },
          },
        },
      },
      data: { hiddenForPrivateGroup: false },
    });
  }

  async update(id: string, data: UpdateGroupDto) {
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "groups" WHERE "id" = ${id} FOR UPDATE`;
          const group = await tx.group.findFirst({
            where: { id, archivedAt: null },
          });
          if (!group) throw new NotFoundException('Group not found');
          if (data.isPrivate ?? group.isPrivate)
            data = { ...data, access: 'closed' };
          if (data.isPrivate && !group.isPrivate)
            await tx.groupJoinRequest.deleteMany({ where: { groupId: id } });
          if (
            data.isPrivate !== undefined &&
            data.isPrivate !== group.isPrivate
          )
            await Promise.all([
              this.hideRecognitions(tx, id, data.isPrivate),
              tx.auditEvent.updateMany({
                where: {
                  targetId: { in: [id, ...(group.slug ? [group.slug] : [])] },
                },
                data: { privateGroup: data.isPrivate },
              }),
            ]);
          if (
            data.access === 'information-only' &&
            group.access !== data.access
          ) {
            const [members, requests] = await Promise.all([
              tx.groupMember.count({
                where: {
                  groupId: id,
                  member: { user: { isSuperAdmin: false } },
                },
              }),
              tx.groupJoinRequest.count({ where: { groupId: id } }),
            ]);
            if (members || requests) {
              throw new ConflictException(
                'Remove members and requests before changing to information-only',
              );
            }
          }
          if (data.access === 'open' && group.access === 'closed') {
            const requests = await tx.groupJoinRequest.count({
              where: { groupId: id },
            });
            if (requests)
              throw new ConflictException(
                'Resolve join requests before changing access',
              );
          }
          const { leaderMemberId, ...details } = data;
          let leaderName: string | undefined;
          if (leaderMemberId) {
            // Only members can lead the group.
            const leader = await tx.member.findFirst({
              where: {
                id: leaderMemberId,
                user: { isActive: true, isSuspended: false },
                groups: { some: { groupId: id } },
              },
              select: {
                firstName: true,
                lastName: true,
                title: true,
                addressByTitle: true,
              },
            });
            if (!leader)
              throw new BadRequestException(
                'Only a member of the group can lead it. Add them to the group first.',
              );
            leaderName = memberName(leader);
          }
          return tx.group.update({
            where: { id },
            data: {
              ...details,
              ...(leaderMemberId !== undefined && { leaderMemberId }),
              ...(leaderName && { leader: leaderName }),
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async archive(id: string) {
    const result = await this.prisma.group.updateMany({
      where: { id, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Group not found');
  }

  async remove(id: string) {
    const group = await this.prisma.group.findUnique({
      where: { id },
      select: { name: true, isPrivate: true },
    });
    if (!group) throw new NotFoundException('Group not found');
    await this.prisma.group.deleteMany({ where: { id } });
    return group;
  }

  async mine(userId: string) {
    return this.prisma.group.findMany({
      where: { archivedAt: null, members: { some: { member: { userId } } } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async mineRequests(userId: string) {
    return this.prisma.groupJoinRequest.findMany({
      where: {
        group: { archivedAt: null, isPrivate: false },
        member: { userId },
      },
      select: { createdAt: true, group: true },
      orderBy: [{ createdAt: 'asc' }, { groupId: 'asc' }],
    });
  }

  async members(id: string, user: AuthenticatedUser) {
    await this.get(id, user);
    const privileged = hasScope(user, 'groups:members:read');
    if (!privileged) {
      const membership = await this.prisma.groupMember.findFirst({
        where: { groupId: id, member: { userId: user.id } },
      });
      if (!membership) throw new ForbiddenException();
    }
    return this.prisma.groupMember.findMany({
      where: { groupId: id },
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
    });
  }

  /** Group admins, and the group's leader, manage join requests. */
  async requireManager(id: string, user: AuthenticatedUser) {
    const group = await this.prisma.group.findFirst({
      where: { id, archivedAt: null },
      select: { isPrivate: true, leaderMember: { select: { userId: true } } },
    });
    if (!group) throw new NotFoundException('Group not found');
    const isAdmin =
      hasRole(user, 'admin') && hasScope(user, 'groups:members:write');
    if (!isAdmin && group.leaderMember?.userId !== user.id && group.isPrivate)
      throw new NotFoundException('Group not found');
    if (!isAdmin && group.leaderMember?.userId !== user.id)
      throw new ForbiddenException();
  }

  /** The leader, a member they've handed join requests to, or a group admin. */
  async requireRequestReviewer(id: string, user: AuthenticatedUser) {
    if (await this.helps(id, user, TeamPermission.REQUESTS)) return;
    await this.requireManager(id, user);
  }

  /** Whether the leader has handed this person a permission on the group. */
  private async helps(
    id: string,
    user: AuthenticatedUser,
    permission: TeamPermission,
  ) {
    const group = await this.prisma.group.findFirst({
      where: { id, archivedAt: null },
      select: { id: true },
    });
    return Boolean(
      group &&
      (await hasTeamPermission(this.prisma, 'group', id, user.id, permission)),
    );
  }

  /**
   * Who plans the rota: workers in the group (unless only deleting it), members the leader has
   * handed the rota to, the leader and group admins.
   */
  async requireRosterManager(
    id: string,
    user: AuthenticatedUser,
    allowWorker = true,
  ) {
    if (await this.helps(id, user, TeamPermission.ROTA)) return;
    if (allowWorker && hasRole(user, 'worker')) {
      const membership = await this.prisma.groupMember.findFirst({
        where: {
          groupId: id,
          group: { archivedAt: null },
          member: { userId: user.id },
        },
        select: { memberId: true },
      });
      if (membership) return;
    }
    await this.requireManager(id, user);
  }

  async requests(id: string) {
    const group = await this.prisma.group.findFirst({
      where: { id, archivedAt: null },
      select: { id: true },
    });
    if (!group) throw new NotFoundException('Group not found');
    return this.prisma.groupJoinRequest.findMany({
      where: { groupId: id },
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
      orderBy: [{ createdAt: 'asc' }, { memberId: 'asc' }],
    });
  }

  async join(id: string, user: AuthenticatedUser) {
    const result = await this.joinOrRequest(id, user);
    if (result.status === 'pending') await this.notifyRequest(id, user.id);
    return result;
  }

  /**
   * Tells the group's leader and the admins who approve requests (the account owner among
   * them) that someone asked to join. Never throws.
   */
  private async notifyRequest(groupId: string, requesterUserId: string) {
    if (!this.notifications) return;
    try {
      const [group, requester, admins] = await Promise.all([
        this.prisma.group.findUnique({
          where: { id: groupId },
          select: { name: true, leaderMember: { select: { userId: true } } },
        }),
        this.prisma.member.findUnique({
          where: { userId: requesterUserId },
          select: {
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
          },
        }),
        this.prisma.user.findMany({
          where: adminsWithScope('groups:members:write'),
          select: { id: true },
          take: 20,
        }),
      ]);
      if (!group || !requester) return;
      const recipients = new Set([
        ...(group.leaderMember ? [group.leaderMember.userId] : []),
        ...admins.map((admin) => admin.id),
      ]);
      recipients.delete(requesterUserId);
      for (const recipientUserId of recipients)
        await this.notifications.membership({
          recipientUserId,
          title: 'New request to join',
          body: `${memberName(requester)} would like to join ${group.name}.`,
          kind: 'GROUP',
          id: groupId,
        });
    } catch {
      // A missed notification must not undo the request.
    }
  }

  private joinOrRequest(id: string, user: AuthenticatedUser) {
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          const group = await tx.group.findFirst({
            where: { id, archivedAt: null },
          });
          if (!group) throw new NotFoundException('Group not found');
          if (group.isPrivate) throw new NotFoundException('Group not found');
          // Anyone can ask to join a closed group (or one saved without a type); the leader approves.
          if (group.access === 'information-only')
            throw new ConflictException('This group does not accept members');
          const member = await tx.member.findUnique({
            where: { userId: user.id },
            select: { id: true, gender: true },
          });
          if (!member)
            throw new ForbiddenException('A member profile is required');
          if (group.gender && member.gender !== group.gender)
            throw new ForbiddenException(
              member.gender === 'UNSPECIFIED'
                ? `This group is for ${group.gender === 'MALE' ? 'men' : 'women'}. Add your gender to your profile to join.`
                : `This group is for ${group.gender === 'MALE' ? 'men' : 'women'}.`,
            );
          const key = { groupId: id, memberId: member.id };
          if (
            await tx.groupMember.findUnique({
              where: { groupId_memberId: key },
            })
          ) {
            throw new ConflictException('Already a group member');
          }
          if (group.access === 'open') {
            await tx.groupMember.create({ data: key });
            return { status: 'member' };
          }
          await tx.groupJoinRequest.upsert({
            where: { groupId_memberId: key },
            create: key,
            update: {},
          });
          return { status: 'pending' };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async leave(id: string, userId: string) {
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await lockOwnerMemberships(tx);
          const group = await tx.group.findFirst({
            where: { id, archivedAt: null },
          });
          if (!group) throw new NotFoundException('Group not found');
          const member = await tx.member.findUnique({
            where: { userId },
            select: { id: true, user: { select: { isSuperAdmin: true } } },
          });
          if (!member)
            throw new ForbiddenException('A member profile is required');
          if (member.user.isSuperAdmin)
            throw new ForbiddenException(
              'The account owner cannot leave a group',
            );
          const where = { groupId: id, memberId: member.id };
          // Only members lead: leaving the group ends leading it.
          await tx.group.updateMany({
            where: { id, leaderMemberId: member.id },
            data: { leaderMemberId: null },
          });
          const [membership, request] = await Promise.all([
            tx.groupMember.deleteMany({ where }),
            tx.groupJoinRequest.deleteMany({ where }),
          ]);
          if (!membership.count && !request.count)
            throw new NotFoundException(
              group.isPrivate
                ? 'Group not found'
                : 'Membership or request not found',
            );
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async addMember(id: string, memberId: string, approval = false) {
    await this.addMemberRecord(id, memberId, approval);
    await this.notifyMember(
      id,
      memberId,
      approval ? 'Join request approved' : 'Added to a group',
      approval ? 'You’re now a member of {name}.' : 'You were added to {name}.',
    );
  }

  private async addMemberRecord(
    id: string,
    memberId: string,
    approval: boolean,
  ) {
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          const group = await tx.group.findFirst({
            where: { id, archivedAt: null },
          });
          if (!group) throw new NotFoundException('Group not found');
          if (group.access === 'information-only')
            throw new ConflictException('This group does not accept members');
          const member = await tx.member.findUnique({
            where: { id: memberId },
            select: { id: true },
          });
          if (!member) throw new NotFoundException('Member not found');
          const key = { groupId: id, memberId };
          if (
            approval &&
            !(await tx.groupJoinRequest.findUnique({
              where: { groupId_memberId: key },
            }))
          ) {
            throw new NotFoundException('Join request not found');
          }
          await tx.groupMember.upsert({
            where: { groupId_memberId: key },
            create: key,
            update: {},
          });
          await tx.groupJoinRequest.deleteMany({ where: key });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async removeMember(id: string, memberId: string, requestOnly = false) {
    await this.removeMemberRecord(id, memberId, requestOnly);
    if (requestOnly)
      await this.notifyMember(
        id,
        memberId,
        'Join request declined',
        'Your request to join {name} wasn’t approved. Contact the church if you have questions.',
      );
  }

  private async removeMemberRecord(
    id: string,
    memberId: string,
    requestOnly: boolean,
  ) {
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await lockOwnerMemberships(tx);
          const group = await tx.group.findFirst({
            where: { id, archivedAt: null },
          });
          if (!group) throw new NotFoundException('Group not found');
          const where = { groupId: id, memberId };
          if (!requestOnly) {
            const member = await tx.member.findUnique({
              where: { id: memberId },
              select: { user: { select: { isSuperAdmin: true } } },
            });
            if (member?.user.isSuperAdmin)
              throw new ForbiddenException(
                'The account owner cannot be removed from a group',
              );
          }
          // Only members lead: removing the leader ends their leading it.
          if (!requestOnly)
            await tx.group.updateMany({
              where: { id, leaderMemberId: memberId },
              data: { leaderMemberId: null },
            });
          const result = requestOnly
            ? await tx.groupJoinRequest.deleteMany({ where })
            : await tx.groupMember.deleteMany({ where });
          if (!result.count)
            throw new NotFoundException(
              requestOnly ? 'Join request not found' : 'Membership not found',
            );
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }
}
