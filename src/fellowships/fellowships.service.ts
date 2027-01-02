import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import {
  allowedPermissions,
  hasTeamPermission,
  teamPermissions,
} from '../teams/team-permissions';
import { Prisma } from '../generated/prisma/client';
import { FeedReactionType, TeamPermission } from '../generated/prisma/enums';
import { emptyReactionCounts } from '../feed/reactions';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  CreateFellowshipDto,
  CreateFellowshipPostDto,
  FellowshipDirectoryQueryDto,
} from './fellowships.dto';
import {
  afterTimeCursor,
  cursorResult,
  decodeCursor,
  decodeTimeCursor,
  DEFAULT_PAGE_SIZE,
  encodeCursor,
  encodeTimeCursor,
} from '../common/pagination';
import {
  addOwnersToCommunity,
  lockOwnerMemberships,
} from '../members/owner-memberships';
import { notBlockedBy } from '../safety/blocks';
import { postBody } from '../walls/post-images';
import { retryOnConflict } from '../database/retry-on-conflict';
import { memberName, type NamedMember } from '../members/member-name';

const fellowshipInclude = {
  leader: {
    select: {
      id: true,
      userId: true,
      firstName: true,
      lastName: true,
      title: true,
      addressByTitle: true,
    },
  },
  _count: { select: { memberships: true } },
} satisfies Prisma.FellowshipInclude;

type FellowshipRecord = Prisma.FellowshipGetPayload<{
  include: typeof fellowshipInclude;
}>;

type DirectoryCursor = { name: string; id: string };
type MembershipState = 'NONE' | 'PENDING' | 'MEMBER' | 'LEADER';
const REPLY_PREVIEW_LIMIT = 20;

@Injectable()
export class FellowshipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(
    query: FellowshipDirectoryQueryDto,
    userId?: string,
    asManager = false,
  ) {
    const cursor = query.cursor
      ? decodeCursor<DirectoryCursor>(query.cursor, ({ name, id }) =>
          typeof name === 'string' && name && typeof id === 'string' && id
            ? { name, id }
            : null,
        )
      : undefined;
    const where: Prisma.FellowshipWhereInput = {};
    if (query.area) where.area = { contains: query.area, mode: 'insensitive' };
    if (cursor) {
      where.OR = [
        { name: { gt: cursor.name } },
        { name: cursor.name, id: { gt: cursor.id } },
      ];
    }

    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const records = await this.prisma.fellowship.findMany({
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      include: fellowshipInclude,
    });
    const { items: page, nextCursor } = cursorResult(
      records,
      limit,
      ({ name, id }) => encodeCursor({ name, id }),
    );
    const [states, waiting] = await Promise.all([
      this.membershipStates(page, userId),
      asManager ? this.requestCounts(page.map(({ id }) => id)) : null,
    ]);

    return {
      items: page.map((item) => ({
        ...this.present(item, states.get(item.id) ?? null, asManager),
        ...(waiting ? { pendingRequests: waiting.get(item.id) ?? 0 } : {}),
      })),
      nextCursor,
    };
  }

  async get(slugOrId: string, userId?: string, asManager = false) {
    const fellowship = await this.findFellowship(slugOrId);
    const states = await this.membershipStates([fellowship], userId);
    return {
      ...this.present(fellowship, states.get(fellowship.id) ?? null, asManager),
      // What the leader has handed the viewer: rota, requests or the wall.
      myPermissions: userId
        ? await teamPermissions(
            this.prisma,
            'fellowship',
            fellowship.id,
            userId,
          )
        : [],
    };
  }

  async create(dto: CreateFellowshipDto, userId: string) {
    const { leaderMemberId, ...fields } = dto;
    const member = leaderMemberId
      ? await this.prisma.member.findFirst({
          where: {
            id: leaderMemberId,
            user: { isActive: true, isSuspended: false },
          },
          select: { id: true },
        })
      : null;
    if (leaderMemberId && !member)
      throw new NotFoundException('Leader not found');

    const slug = `${this.slugify(dto.name)}-${randomUUID().slice(0, 8)}`;
    const fellowship = await retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await lockOwnerMemberships(tx);
          const created = await tx.fellowship.create({
            data: { ...fields, slug, leaderMemberId: member?.id ?? null },
          });
          if (member)
            await tx.fellowshipMembership.createMany({
              data: [{ fellowshipId: created.id, memberId: member.id }],
              skipDuplicates: true,
            });
          await addOwnersToCommunity(tx, 'fellowship', created.id);
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
    // Only admins who create fellowships get here, and they set the link.
    return this.get(fellowship.id, userId, true);
  }

  async update(id: string, dto: CreateFellowshipDto, userId: string) {
    await retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          const current = await tx.fellowship.findUnique({
            where: { id },
            select: { leaderMemberId: true },
          });
          if (!current) throw new NotFoundException('Fellowship not found');
          if (
            dto.leaderMemberId &&
            dto.leaderMemberId !== current.leaderMemberId
          ) {
            const leader = await tx.member.findFirst({
              where: {
                id: dto.leaderMemberId,
                user: { isActive: true, isSuspended: false },
              },
              select: { id: true },
            });
            if (!leader) throw new NotFoundException('Leader not found');
            await tx.fellowshipMembership.upsert({
              where: {
                fellowshipId_memberId: {
                  fellowshipId: id,
                  memberId: leader.id,
                },
              },
              create: { fellowshipId: id, memberId: leader.id },
              update: {},
            });
            await tx.fellowshipMembershipRequest.deleteMany({
              where: { fellowshipId: id, memberId: leader.id },
            });
          }
          await tx.fellowship.update({
            where: { id },
            data: {
              ...dto,
              leaderMemberId: dto.leaderMemberId ?? null,
              onlineMeetingUrl:
                dto.meetingMode === 'IN_PERSON' ? null : dto.onlineMeetingUrl,
              venueName:
                dto.meetingMode === 'ONLINE' ? null : (dto.venueName ?? null),
              address:
                dto.meetingMode === 'ONLINE' ? null : (dto.address ?? null),
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
    // Only fellowship managers get here, and they edit the link.
    return this.get(id, userId, true);
  }

  /**
   * Everyone in the fellowship, its leader first, for the leader, members they've handed the rota
   * to (who pick hosts from it) and fellowship managers.
   */
  /**
   * The fellowship's members, leader first. Its members see the names; the leader, rota helpers and
   * fellowship admins also see what each person was handed.
   */
  async members(fellowshipId: string, userId: string, asManager = false) {
    let canManage = true;
    try {
      await this.requireLeader(
        fellowshipId,
        userId,
        asManager,
        TeamPermission.ROTA,
      );
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
      await this.requireMember(fellowshipId, userId);
      canManage = false;
    }
    const fellowship = await this.prisma.fellowship.findUnique({
      where: { id: fellowshipId },
      select: {
        leader: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
          },
        },
        memberships: {
          select: {
            createdAt: true,
            permissions: true,
            member: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                title: true,
                addressByTitle: true,
              },
            },
          },
        },
      },
    });
    if (!fellowship) throw new NotFoundException('Fellowship not found');
    const people = fellowship.memberships.map(
      ({ createdAt, member, permissions }) => ({
        ...member,
        joinedAt: createdAt,
        isLeader: member.id === fellowship.leader?.id,
        permissions: canManage
          ? allowedPermissions('fellowship', permissions)
          : [],
      }),
    );
    // A leader set before memberships were recorded still shows in the list.
    if (
      fellowship.leader &&
      !people.some((person) => person.id === fellowship.leader?.id)
    )
      people.push({
        ...fellowship.leader,
        joinedAt: null as never,
        isLeader: true,
        permissions: [],
      });
    return people.sort(
      (a, b) =>
        Number(b.isLeader) - Number(a.isLeader) ||
        a.firstName.localeCompare(b.firstName) ||
        a.lastName.localeCompare(b.lastName),
    );
  }

  /** Make one of the fellowship's members its leader, or leave it without one. */
  async setLeader(
    fellowshipId: string,
    memberId: string | null,
    userId: string,
  ) {
    const fellowship = await this.prisma.fellowship.findUnique({
      where: { id: fellowshipId },
      select: { leaderMemberId: true },
    });
    if (!fellowship) throw new NotFoundException('Fellowship not found');
    if (memberId && memberId !== fellowship.leaderMemberId) {
      const membership = await this.prisma.fellowshipMembership.findFirst({
        where: {
          fellowshipId,
          memberId,
          member: { user: { isActive: true, isSuspended: false } },
        },
        select: { memberId: true },
      });
      if (!membership)
        throw new BadRequestException(
          'Only an active member of this fellowship can lead it.',
        );
    }
    await this.prisma.fellowship.update({
      where: { id: fellowshipId },
      data: { leaderMemberId: memberId },
    });
    return this.get(fellowshipId, userId);
  }

  /** Take someone out of the fellowship. Its leader has to be replaced first. */
  async removeMember(
    fellowshipId: string,
    memberId: string,
    userId: string,
    asManager = false,
  ) {
    await this.requireLeader(fellowshipId, userId, asManager);
    const fellowship = await this.prisma.fellowship.findUnique({
      where: { id: fellowshipId },
      select: { leaderMemberId: true },
    });
    if (fellowship?.leaderMemberId === memberId)
      throw new ConflictException(
        'Choose another leader before removing the current one.',
      );
    const removed = await this.prisma.fellowshipMembership.deleteMany({
      where: { fellowshipId, memberId },
    });
    if (!removed.count)
      throw new NotFoundException('This person is not in the fellowship');
    return null;
  }

  async meetingLocation(id: string) {
    const fellowship = await this.prisma.fellowship.findUnique({
      where: { id },
      select: { venueName: true, address: true },
    });
    if (!fellowship) throw new NotFoundException('Fellowship not found');
    return fellowship;
  }

  async mine(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) return [];
    const records = await this.prisma.fellowship.findMany({
      where: {
        OR: [
          { leaderMemberId: member.id },
          { memberships: { some: { memberId: member.id } } },
        ],
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: fellowshipInclude,
    });
    const states = await this.membershipStates(records, userId);
    return records.map((item) =>
      this.present(item, states.get(item.id) ?? null),
    );
  }

  async myRequests(userId: string) {
    return this.prisma.fellowshipMembershipRequest.findMany({
      where: { member: { userId } },
      select: {
        createdAt: true,
        fellowship: {
          select: { id: true, slug: true, name: true, area: true },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { fellowshipId: 'asc' }],
    });
  }

  async requestMembership(fellowshipId: string, userId: string) {
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          const fellowship = await tx.fellowship.findUnique({
            where: { id: fellowshipId },
            select: { leaderMemberId: true },
          });
          if (!fellowship) throw new NotFoundException('Fellowship not found');
          const member = await tx.member.findUnique({
            where: { userId },
            select: { id: true },
          });
          if (!member)
            throw new ForbiddenException('A member profile is required');
          if (member.id === fellowship.leaderMemberId)
            return { status: 'LEADER' as const };

          const key = { fellowshipId, memberId: member.id };
          if (
            await tx.fellowshipMembership.findUnique({
              where: { fellowshipId_memberId: key },
            })
          ) {
            return { status: 'MEMBER' as const };
          }
          await tx.fellowshipMembershipRequest.upsert({
            where: { fellowshipId_memberId: key },
            create: key,
            update: {},
          });
          return { status: 'PENDING' as const, requesterId: member.id };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    ).then(async (result) => {
      if (result.status !== 'PENDING' || !('requesterId' in result))
        return result;
      await this.notifyLeaderOfRequest(fellowshipId, result.requesterId);
      return { status: result.status };
    });
  }

  private async notifyLeaderOfRequest(
    fellowshipId: string,
    requesterId: string,
  ) {
    const [fellowship, requester] = await Promise.all([
      this.prisma.fellowship.findUnique({
        where: { id: fellowshipId },
        select: { name: true, leader: { select: { userId: true } } },
      }),
      this.prisma.member.findUnique({
        where: { id: requesterId },
        select: {
          firstName: true,
          lastName: true,
          title: true,
          addressByTitle: true,
        },
      }),
    ]);
    if (!fellowship?.leader || !requester) return;
    await this.notifications.membership({
      recipientUserId: fellowship.leader.userId,
      title: 'New membership request',
      body: `${memberName(requester)} asked to join ${fellowship.name}.`,
      kind: 'FELLOWSHIP',
      id: fellowshipId,
    });
  }

  private async notifyRequester(
    fellowshipId: string,
    memberId: string,
    approved: boolean,
  ) {
    const [fellowship, member] = await Promise.all([
      this.prisma.fellowship.findUnique({
        where: { id: fellowshipId },
        select: { name: true },
      }),
      this.prisma.member.findUnique({
        where: { id: memberId },
        select: { userId: true },
      }),
    ]);
    if (!fellowship || !member) return;
    await this.notifications.membership({
      recipientUserId: member.userId,
      title: approved
        ? 'Welcome to the fellowship'
        : 'Membership request declined',
      body: approved
        ? `Your request to join ${fellowship.name} was approved.`
        : `Your request to join ${fellowship.name} wasn’t approved this time.`,
      kind: 'FELLOWSHIP',
      id: fellowshipId,
    });
  }

  async requests(fellowshipId: string, userId: string, asManager = false) {
    await this.requireLeader(
      fellowshipId,
      userId,
      asManager,
      TeamPermission.REQUESTS,
    );
    return this.prisma.fellowshipMembershipRequest.findMany({
      where: { fellowshipId },
      select: {
        createdAt: true,
        member: {
          select: {
            id: true,
            userId: true,
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { memberId: 'asc' }],
    });
  }

  async approve(
    fellowshipId: string,
    memberId: string,
    userId: string,
    asManager = false,
  ) {
    await this.requireLeader(
      fellowshipId,
      userId,
      asManager,
      TeamPermission.REQUESTS,
    );
    return retryOnConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          const key = { fellowshipId, memberId };
          const request = await tx.fellowshipMembershipRequest.findUnique({
            where: { fellowshipId_memberId: key },
          });
          if (!request)
            throw new NotFoundException('Membership request not found');
          await tx.fellowshipMembership.upsert({
            where: { fellowshipId_memberId: key },
            create: key,
            update: {},
          });
          await tx.fellowshipMembershipRequest.delete({
            where: { fellowshipId_memberId: key },
          });
          return { status: 'MEMBER' as const };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    ).then(async (result) => {
      await this.notifyRequester(fellowshipId, memberId, true);
      return result;
    });
  }

  async reject(
    fellowshipId: string,
    memberId: string,
    userId: string,
    asManager = false,
  ) {
    await this.requireLeader(
      fellowshipId,
      userId,
      asManager,
      TeamPermission.REQUESTS,
    );
    const result = await this.prisma.fellowshipMembershipRequest.deleteMany({
      where: { fellowshipId, memberId },
    });
    if (!result.count)
      throw new NotFoundException('Membership request not found');
    await this.notifyRequester(fellowshipId, memberId, false);
  }

  async posts(
    fellowshipId: string,
    cursorToken?: string,
    requestedLimit?: number,
    /** The signed-in viewer, whose blocks are left out. */
    viewerId?: string,
  ) {
    await this.ensureFellowshipExists(fellowshipId);
    const where: Prisma.FellowshipPostWhereInput = {
      fellowshipId,
      parentId: null,
      author: notBlockedBy(viewerId),
    };
    if (cursorToken)
      Object.assign(
        where,
        afterTimeCursor(decodeTimeCursor(cursorToken), 'older'),
      );

    const limit = requestedLimit ?? DEFAULT_PAGE_SIZE;
    const roots = await this.prisma.fellowshipPost.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: {
        author: {
          select: {
            id: true,
            userId: true,
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
          },
        },
      },
    });
    const { items: page, nextCursor } = cursorResult(
      roots,
      limit,
      encodeTimeCursor,
    );
    const replyPages = await Promise.all(
      page.map((post) =>
        this.replyPage(
          fellowshipId,
          post.id,
          undefined,
          REPLY_PREVIEW_LIMIT,
          viewerId,
        ),
      ),
    );

    const reactions = await this.postReactions(
      page.map((post) => post.id),
      viewerId,
    );

    return {
      items: page.map((post, index) => ({
        ...this.presentPost(post),
        reactionCounts: reactions.counts.get(post.id) ?? emptyReactionCounts(),
        myReaction: reactions.mine.get(post.id) ?? null,
        replies: replyPages[index].items,
        repliesNextCursor: replyPages[index].nextCursor,
      })),
      nextCursor,
    };
  }

  /**
   * Reactions on top-level wall posts: how many of each, and the viewer's own. Members react
   * through the feed (FELLOWSHIP_POST), so the wall and the feed show the same reactions.
   */
  private async postReactions(postIds: string[], viewerId?: string) {
    const counts = new Map<string, Record<FeedReactionType, number>>();
    const mine = new Map<string, FeedReactionType>();
    if (!postIds.length) return { counts, mine };
    const [grouped, own] = await Promise.all([
      this.prisma.feedReaction.groupBy({
        by: ['fellowshipPostId', 'reaction'],
        where: { fellowshipPostId: { in: postIds } },
        _count: { _all: true },
      }),
      viewerId
        ? this.prisma.feedReaction.findMany({
            where: {
              fellowshipPostId: { in: postIds },
              member: { userId: viewerId },
            },
            select: { fellowshipPostId: true, reaction: true },
          })
        : Promise.resolve([]),
    ]);
    for (const row of grouped) {
      if (!row.fellowshipPostId) continue;
      const entry = counts.get(row.fellowshipPostId) ?? emptyReactionCounts();
      entry[row.reaction] = row._count._all;
      counts.set(row.fellowshipPostId, entry);
    }
    for (const row of own)
      if (row.fellowshipPostId) mine.set(row.fellowshipPostId, row.reaction);
    return { counts, mine };
  }

  async replies(
    fellowshipId: string,
    postId: string,
    cursorToken?: string,
    requestedLimit?: number,
    viewerId?: string,
  ) {
    const parent = await this.prisma.fellowshipPost.findFirst({
      where: { id: postId, fellowshipId, parentId: null },
      select: { id: true },
    });
    if (!parent) throw new NotFoundException('Wall post not found');
    return this.replyPage(
      fellowshipId,
      postId,
      cursorToken,
      requestedLimit ?? DEFAULT_PAGE_SIZE,
      viewerId,
    );
  }

  private async replyPage(
    fellowshipId: string,
    postId: string,
    cursorToken: string | undefined,
    limit: number,
    viewerId?: string,
  ) {
    const where: Prisma.FellowshipPostWhereInput = {
      fellowshipId,
      parentId: postId,
      author: notBlockedBy(viewerId),
    };
    if (cursorToken)
      Object.assign(
        where,
        afterTimeCursor(decodeTimeCursor(cursorToken), 'newer'),
      );
    const records = await this.prisma.fellowshipPost.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
      include: {
        author: {
          select: {
            id: true,
            userId: true,
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
          },
        },
      },
    });
    const page = cursorResult(records, limit, encodeTimeCursor);
    return {
      items: page.items.map((reply) => this.presentPost(reply)),
      nextCursor: page.nextCursor,
    };
  }

  async createPost(
    fellowshipId: string,
    dto: CreateFellowshipPostDto,
    userId: string,
  ) {
    const memberId = await this.requireMember(fellowshipId, userId);
    const post = await this.prisma.$transaction(async (tx) => {
      const created = await tx.fellowshipPost.create({
        data: {
          fellowshipId,
          authorId: memberId,
          ...postBody(dto.content, dto.images),
        },
        include: {
          author: {
            select: {
              id: true,
              userId: true,
              firstName: true,
              lastName: true,
              title: true,
              addressByTitle: true,
            },
          },
        },
      });
      await this.notifications.fellowshipPost(tx, created);
      return created;
    });
    return this.presentPost(post);
  }

  async reply(
    fellowshipId: string,
    postId: string,
    dto: CreateFellowshipPostDto,
    userId: string,
  ) {
    const memberId = await this.requireMember(fellowshipId, userId);
    const parent = await this.prisma.fellowshipPost.findFirst({
      where: { id: postId, fellowshipId, parentId: null },
      select: { id: true },
    });
    if (!parent) throw new NotFoundException('Wall post not found');
    const post = await this.prisma.$transaction(async (tx) => {
      const created = await tx.fellowshipPost.create({
        data: {
          fellowshipId,
          authorId: memberId,
          parentId: postId,
          ...postBody(dto.content, dto.images),
        },
        include: {
          author: {
            select: {
              id: true,
              userId: true,
              firstName: true,
              lastName: true,
              title: true,
              addressByTitle: true,
            },
          },
        },
      });
      await this.notifications.fellowshipPost(tx, created);
      return created;
    });
    return this.presentPost(post);
  }

  /** The author, the fellowship leader or a fellowship manager can delete a post. Replies go with it. */
  async deletePost(
    fellowshipId: string,
    postId: string,
    userId: string,
    asManager = false,
  ) {
    const post = await this.prisma.fellowshipPost.findFirst({
      where: { id: postId, fellowshipId },
      select: {
        author: { select: { userId: true } },
        fellowship: { select: { leader: { select: { userId: true } } } },
      },
    });
    if (!post) throw new NotFoundException('Wall post not found');
    if (
      !asManager &&
      post.author.userId !== userId &&
      post.fellowship.leader?.userId !== userId &&
      !(await hasTeamPermission(
        this.prisma,
        'fellowship',
        fellowshipId,
        userId,
        TeamPermission.WALL,
      ))
    )
      throw new ForbiddenException();
    await this.prisma.fellowshipPost.deleteMany({
      where: { id: postId, fellowshipId },
    });
  }

  private async findFellowship(slugOrId: string) {
    const fellowship = await this.prisma.fellowship.findFirst({
      where: { OR: [{ id: slugOrId }, { slug: slugOrId }] },
      include: fellowshipInclude,
    });
    if (!fellowship) throw new NotFoundException('Fellowship not found');
    return fellowship;
  }

  private async ensureFellowshipExists(id: string) {
    if (
      !(await this.prisma.fellowship.findUnique({
        where: { id },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Fellowship not found');
  }

  private async requestCounts(ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.prisma.fellowshipMembershipRequest.groupBy({
      by: ['fellowshipId'],
      where: { fellowshipId: { in: ids } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.fellowshipId, row._count._all]));
  }

  private async membershipStates(
    fellowships: FellowshipRecord[],
    userId?: string,
  ) {
    const states = new Map<string, MembershipState | null>();
    if (!userId) {
      for (const item of fellowships) states.set(item.id, null);
      return states;
    }
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) {
      for (const item of fellowships) states.set(item.id, 'NONE');
      return states;
    }
    const ids = fellowships.map((item) => item.id);
    const [memberships, requests] = await Promise.all([
      this.prisma.fellowshipMembership.findMany({
        where: { fellowshipId: { in: ids }, memberId: member.id },
        select: { fellowshipId: true },
      }),
      this.prisma.fellowshipMembershipRequest.findMany({
        where: { fellowshipId: { in: ids }, memberId: member.id },
        select: { fellowshipId: true },
      }),
    ]);
    const memberIds = new Set(memberships.map((item) => item.fellowshipId));
    const requestIds = new Set(requests.map((item) => item.fellowshipId));
    for (const item of fellowships) {
      states.set(
        item.id,
        item.leaderMemberId === member.id
          ? 'LEADER'
          : memberIds.has(item.id)
            ? 'MEMBER'
            : requestIds.has(item.id)
              ? 'PENDING'
              : 'NONE',
      );
    }
    return states;
  }

  /**
   * A fellowship as the API gives it. How many belong is for signed-in people
   * (`state` is null for anyone else). The online meeting link is only for the
   * fellowship's own members and leader, and for admins who manage
   * fellowships, who set it.
   */
  private present(
    item: FellowshipRecord,
    state: MembershipState | null,
    asManager = false,
  ) {
    const signedIn = state !== null;
    const inside = state === 'MEMBER' || state === 'LEADER' || asManager;
    const leaderName = item.leader ? memberName(item.leader) : null;
    return {
      id: item.id,
      slug: item.slug,
      name: item.name,
      description: item.description,
      area: item.area,
      meetingDayOfWeek: item.meetingDayOfWeek,
      meetingStartTime: item.meetingStartTime,
      timezone: item.timezone,
      meetingMode: item.meetingMode,
      onlineMeetingUrl: inside ? item.onlineMeetingUrl : null,
      venueName: item.venueName,
      leader: item.leader
        ? {
            id: item.leader.userId,
            memberId: item.leader.id,
            displayName: leaderName,
          }
        : null,
      leaderName,
      memberCount: signedIn ? item._count.memberships : null,
      currentUserMembershipState: state,
    };
  }

  private presentPost(post: {
    id: string;
    parentId: string | null;
    content: string;
    images: string[];
    createdAt: Date;
    author: NamedMember & { id: string; userId: string };
  }) {
    return {
      id: post.id,
      parentId: post.parentId,
      content: post.content,
      images: post.images,
      createdAt: post.createdAt,
      author: {
        id: post.author.userId,
        memberId: post.author.id,
        displayName: memberName(post.author),
      },
    };
  }

  /**
   * The leader or a fellowship manager; with a permission, also a member the leader has handed it
   * to.
   */
  async requireLeader(
    fellowshipId: string,
    userId: string,
    asManager: boolean,
    permission?: TeamPermission,
  ) {
    const fellowship = await this.prisma.fellowship.findUnique({
      where: { id: fellowshipId },
      select: { leaderMemberId: true },
    });
    if (!fellowship) throw new NotFoundException('Fellowship not found');
    if (asManager) return;
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (member && member.id === fellowship.leaderMemberId) return;
    if (
      permission &&
      (await hasTeamPermission(
        this.prisma,
        'fellowship',
        fellowshipId,
        userId,
        permission,
      ))
    )
      return;
    throw new ForbiddenException();
  }

  /**
   * Its members and leader, and admins who manage fellowships: everyone who may see what's
   * inside it (wall, hosting rota, members). Anyone else gets 403.
   */
  async requireInsider(
    fellowshipId: string,
    userId: string,
    asManager: boolean,
  ) {
    if (asManager) return this.ensureFellowshipExists(fellowshipId);
    await this.requireMember(fellowshipId, userId);
  }

  private async requireMember(fellowshipId: string, userId: string) {
    const fellowship = await this.prisma.fellowship.findUnique({
      where: { id: fellowshipId },
      select: { leaderMemberId: true },
    });
    if (!fellowship) throw new NotFoundException('Fellowship not found');
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) throw new ForbiddenException('A member profile is required');
    if (member.id === fellowship.leaderMemberId) return member.id;
    const membership = await this.prisma.fellowshipMembership.findUnique({
      where: {
        fellowshipId_memberId: { fellowshipId, memberId: member.id },
      },
      select: { memberId: true },
    });
    if (!membership)
      throw new ForbiddenException(
        'Approved fellowship membership is required',
      );
    return member.id;
  }

  private slugify(value: string) {
    const slug = value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return slug || 'fellowship';
  }
}
