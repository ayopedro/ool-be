import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../database/prisma.service';
import { FeedReactionType } from '../generated/prisma/enums';
import { notBlockedBy } from '../safety/blocks';
import { postBody, postPreview } from '../walls/post-images';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  CommentQueryDto,
  CreateMemberPostDto,
  FeedQueryDto,
} from './feed.dto';

import { mentionedMemberIds, withoutMentionMarkup } from './mentions';
import {
  decodeCursor,
  DEFAULT_PAGE_SIZE,
  encodeCursor,
} from '../common/pagination';
import { ACTIVE_USER } from '../auth/active-user';
import {
  memberName,
  memberNameSelect,
  type NamedMember,
} from '../members/member-name';
import { requireNamedMember } from '../members/require-member';
import { emptyReactionCounts } from './reactions';
export enum FeedType {
  ANNOUNCEMENT = 'ANNOUNCEMENT',
  FELLOWSHIP_POST = 'FELLOWSHIP_POST',
  MEMBER_POST = 'MEMBER_POST',
  RECOGNITION = 'RECOGNITION',
  /** Group and department wall posts: never listed in the feed, but they take reactions. */
  GROUP_POST = 'GROUP_POST',
  DEPARTMENT_POST = 'DEPARTMENT_POST',
}
const feedTypes = Object.values(FeedType);
/** Kinds that only live on a wall and never appear in the feed itself. */
const wallOnly = new Set<FeedType>([
  FeedType.GROUP_POST,
  FeedType.DEPARTMENT_POST,
]);
/** Feed items that take comments. Fellowship posts use replies on the fellowship wall instead. */
/** Announcements only take reactions; member posts and recognitions also take comments. */
const commentSource = {
  MEMBER_POST: 'memberPostId',
  RECOGNITION: 'recognitionId',
} as const;
export type CommentableType = keyof typeof commentSource;
export const COMMENT_PAGE_SIZE = 20;
/** The most reactions listed for one item. */
export const REACTOR_LIMIT = 500;

const reactionSource = {
  ANNOUNCEMENT: 'announcementId',
  FELLOWSHIP_POST: 'fellowshipPostId',
  MEMBER_POST: 'memberPostId',
  RECOGNITION: 'recognitionId',
  GROUP_POST: 'groupPostId',
  DEPARTMENT_POST: 'departmentPostId',
} as const;
type FeedCursor = {
  createdAt: string | null;
  type: FeedType;
  sourceId: string;
};
type FeedCursorWhere = {
  OR: (
    { createdAt: { lt: Date } } | { createdAt: Date; id?: { lt: string } }
  )[];
};
/** `id` is the user id; `memberId` links to the member profile. */
type FeedAuthor = {
  id: string | null;
  memberId?: string;
  displayName: string | null;
  photoUrl?: string | null;
};
type FeedItem = {
  id: string;
  sourceId: string;
  type: FeedType;
  createdAt: Date | null;
  text: string;
  author: FeedAuthor | null;
  isOwner: boolean;
  title?: string;
  /** Photos on a member's post. */
  images?: string[];
  /** Announcements with a picture. */
  imageUrl?: string | null;
  imageAlt?: string | null;
  fellowshipId?: string;
  fellowshipName?: string;
  recipientName?: string;
};
type ReactionSource = {
  announcementId: string | null;
  fellowshipPostId: string | null;
  memberPostId: string | null;
  recognitionId: string | null;
  groupPostId?: string | null;
  departmentPostId?: string | null;
};

@Injectable()
export class FeedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** One feed item, presented exactly as in the feed (reactions and comment counts included). */
  async item(userId: string, type: FeedType, sourceId: string) {
    const page = await this.list(
      userId,
      { limit: 1 },
      { item: { type, sourceId } },
    );
    const found = page.items[0];
    if (!found) throw new NotFoundException('Feed item not found');
    return found;
  }

  async list(
    userId: string,
    query: FeedQueryDto,
    only: { item?: { type: FeedType; sourceId: string } } = {},
  ) {
    const member = await requireNamedMember(this.prisma, userId);
    const cursor = query.cursor
      ? decodeCursor(query.cursor, readFeedCursor)
      : undefined;
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const onlyMine = Boolean(query.mine);
    // "My posts" only has things members write; a single item only queries its own source.
    // House fellowship posts stay on their fellowship's wall, so the main feed isn't crowded
    // with them; they still show under "My posts" and open (and take reactions) one at a time.
    const wants = (type: FeedType) =>
      wallOnly.has(type)
        ? false
        : only.item
          ? only.item.type === type
          : onlyMine
            ? type === FeedType.MEMBER_POST || type === FeedType.FELLOWSHIP_POST
            : type !== FeedType.FELLOWSHIP_POST;
    const idWhere = (type: FeedType) =>
      only.item?.type === type ? { id: only.item.sourceId } : {};
    const authorWhere = onlyMine
      ? { author: { userId, user: ACTIVE_USER } }
      : { author: { user: ACTIVE_USER, ...notBlockedBy(userId) } };

    const fellowshipIds = wants(FeedType.FELLOWSHIP_POST)
      ? await this.memberFellowshipIds(member.id)
      : [];
    const [announcements, recognitions, memberPosts, fellowshipPosts] =
      await Promise.all([
        !wants(FeedType.ANNOUNCEMENT)
          ? Promise.resolve([])
          : this.prisma.announcement.findMany({
              where: {
                status: 'PUBLISHED',
                ...idWhere(FeedType.ANNOUNCEMENT),
                ...(cursor ? this.announcementCursorWhere(cursor) : {}),
              },
              select: {
                id: true,
                title: true,
                body: true,
                publishedAt: true,
                imageUrl: true,
                imageAlt: true,
              },
              orderBy: [
                { publishedAt: { sort: 'desc', nulls: 'last' } },
                { id: 'desc' },
              ],
              take: limit + 1,
            }),
        !wants(FeedType.RECOGNITION)
          ? Promise.resolve([])
          : this.prisma.recognition.findMany({
              where: {
                hiddenForPrivateGroup: false,
                ...idWhere(FeedType.RECOGNITION),
                ...(cursor
                  ? this.cursorWhere(cursor, FeedType.RECOGNITION)
                  : {}),
              },
              select: {
                id: true,
                content: true,
                authorName: true,
                recipientName: true,
                createdAt: true,
              },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: limit + 1,
            }),
        !wants(FeedType.MEMBER_POST)
          ? Promise.resolve([])
          : this.prisma.memberPost.findMany({
              where: {
                ...authorWhere,
                ...idWhere(FeedType.MEMBER_POST),
                ...(cursor
                  ? this.cursorWhere(cursor, FeedType.MEMBER_POST)
                  : {}),
              },
              select: {
                id: true,
                content: true,
                images: true,
                createdAt: true,
                author: {
                  select: {
                    id: true,
                    userId: true,
                    firstName: true,
                    lastName: true,
                    title: true,
                    addressByTitle: true,
                    photoUrl: true,
                  },
                },
              },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: limit + 1,
            }),
        fellowshipIds.length
          ? this.prisma.fellowshipPost.findMany({
              where: {
                fellowshipId: { in: fellowshipIds },
                parentId: null,
                ...authorWhere,
                ...idWhere(FeedType.FELLOWSHIP_POST),
                ...(cursor
                  ? this.cursorWhere(cursor, FeedType.FELLOWSHIP_POST)
                  : {}),
              },
              select: {
                id: true,
                content: true,
                createdAt: true,
                author: {
                  select: {
                    id: true,
                    userId: true,
                    firstName: true,
                    lastName: true,
                    title: true,
                    addressByTitle: true,
                    photoUrl: true,
                  },
                },
                fellowship: { select: { id: true, name: true } },
              },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: limit + 1,
            })
          : Promise.resolve([]),
      ] as const);

    const items: FeedItem[] = [
      ...announcements.map((item): FeedItem => ({
        id: `ANNOUNCEMENT:${item.id}`,
        sourceId: item.id,
        type: FeedType.ANNOUNCEMENT,
        createdAt: item.publishedAt,
        text: item.body,
        title: item.title,
        imageUrl: item.imageUrl,
        imageAlt: item.imageAlt,
        author: null,
        isOwner: false,
      })),
      ...recognitions.map((item): FeedItem => ({
        id: `RECOGNITION:${item.id}`,
        sourceId: item.id,
        type: FeedType.RECOGNITION,
        createdAt: item.createdAt,
        text: item.content,
        author: item.authorName
          ? { id: null, displayName: item.authorName }
          : null,
        recipientName: item.recipientName,
        isOwner: false,
      })),
      ...memberPosts.map((item): FeedItem => ({
        id: `MEMBER_POST:${item.id}`,
        sourceId: item.id,
        type: FeedType.MEMBER_POST,
        createdAt: item.createdAt,
        text: item.content,
        images: item.images,
        author: {
          id: item.author.userId,
          memberId: item.author.id,
          displayName: memberName(item.author),
          photoUrl: item.author.photoUrl,
        },
        isOwner: item.author.userId === userId,
      })),
      ...fellowshipPosts.map((item): FeedItem => ({
        id: `FELLOWSHIP_POST:${item.id}`,
        sourceId: item.id,
        type: FeedType.FELLOWSHIP_POST,
        createdAt: item.createdAt,
        text: item.content,
        author: {
          id: item.author.userId,
          memberId: item.author.id,
          displayName: memberName(item.author),
          photoUrl: item.author.photoUrl,
        },
        fellowshipId: item.fellowship.id,
        fellowshipName: item.fellowship.name,
        isOwner: false,
      })),
    ];

    items.sort((left, right) => {
      if (left.createdAt === null && right.createdAt !== null) return 1;
      if (left.createdAt !== null && right.createdAt === null) return -1;
      const byDate =
        (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0);
      if (byDate) return byDate;
      return right.id < left.id ? -1 : right.id > left.id ? 1 : 0;
    });

    const page = items.slice(0, limit);
    const sources = page.map((item) => ({
      [reactionSource[item.type]]: item.sourceId,
    }));
    const [counts, mine] = sources.length
      ? await Promise.all([
          this.prisma.feedReaction.groupBy({
            by: [
              'announcementId',
              'recognitionId',
              'memberPostId',
              'fellowshipPostId',
              'reaction',
            ],
            where: { OR: sources },
            _count: { _all: true },
          }),
          this.prisma.feedReaction.findMany({
            where: { memberId: member.id, OR: sources },
            select: {
              announcementId: true,
              recognitionId: true,
              memberPostId: true,
              fellowshipPostId: true,
              reaction: true,
            },
          }),
        ])
      : [[], []];
    const countById = new Map<string, Record<FeedReactionType, number>>();
    for (const reaction of counts) {
      const id = this.reactionId(reaction);
      const itemCounts = countById.get(id) ?? emptyReactionCounts();
      itemCounts[reaction.reaction] = reaction._count._all;
      countById.set(id, itemCounts);
    }
    const mineById = new Map(
      mine.map((reaction) => [this.reactionId(reaction), reaction.reaction]),
    );
    const hasMore =
      items.length > limit ||
      announcements.length > limit ||
      recognitions.length > limit ||
      memberPosts.length > limit ||
      fellowshipPosts.length > limit;
    const last = page[page.length - 1];
    const commentable = page.filter((item) => item.type in commentSource);
    const commentCounts = commentable.length
      ? await this.prisma.feedComment.groupBy({
          by: ['announcementId', 'recognitionId', 'memberPostId'],
          where: {
            OR: commentable.map((item) => ({
              [commentSource[item.type as CommentableType]]: item.sourceId,
            })),
            // Count what they can see.
            member: { user: ACTIVE_USER, ...notBlockedBy(userId) },
          },
          _count: { _all: true },
        })
      : [];
    const commentCountById = new Map(
      commentCounts.map((row) => [
        row.announcementId
          ? `ANNOUNCEMENT:${row.announcementId}`
          : row.recognitionId
            ? `RECOGNITION:${row.recognitionId}`
            : `MEMBER_POST:${row.memberPostId}`,
        row._count._all,
      ]),
    );
    return {
      items: page.map((item) => ({
        ...item,
        reactionCounts: countById.get(item.id) ?? emptyReactionCounts(),
        myReaction: mineById.get(item.id) ?? null,
        commentCount:
          item.type in commentSource
            ? (commentCountById.get(item.id) ?? 0)
            : null,
      })),
      nextCursor:
        hasMore && last
          ? encodeCursor({
              createdAt: last.createdAt?.toISOString() ?? null,
              type: last.type,
              sourceId: last.sourceId,
            })
          : null,
    };
  }

  async createPost(userId: string, dto: CreateMemberPostDto) {
    const member = await requireNamedMember(this.prisma, userId);
    const post = await this.prisma.memberPost.create({
      data: { authorId: member.id, ...postBody(dto.content, dto.images) },
      select: {
        id: true,
        content: true,
        images: true,
        createdAt: true,
        author: {
          select: {
            id: true,
            userId: true,
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
            photoUrl: true,
          },
        },
      },
    });
    await this.notifications.mentioned({
      memberIds: mentionedMemberIds(post.content),
      actorMemberId: member.id,
      actorName: memberName(member),
      kind: 'MEMBER_POST',
      id: post.id,
      preview: postPreview({
        content: withoutMentionMarkup(post.content),
        images: post.images,
      }),
      inComment: false,
    });
    return {
      id: `MEMBER_POST:${post.id}`,
      sourceId: post.id,
      type: 'MEMBER_POST' as const,
      createdAt: post.createdAt,
      text: post.content,
      images: post.images,
      author: {
        id: post.author.userId,
        memberId: post.author.id,
        displayName: memberName(post.author),
        photoUrl: post.author.photoUrl,
      },
      isOwner: true,
      reactionCounts: emptyReactionCounts(),
      myReaction: null,
    };
  }

  async setReaction(
    userId: string,
    type: FeedType,
    sourceId: string,
    reaction: FeedReactionType | null,
  ) {
    const member = await requireNamedMember(this.prisma, userId);
    const visible = await this.visibleItem(member, type, sourceId);
    const source = { [reactionSource[type]]: sourceId };
    if (reaction !== null) {
      const where = {
        ANNOUNCEMENT: {
          memberId_announcementId: {
            memberId: member.id,
            announcementId: sourceId,
          },
        },
        RECOGNITION: {
          memberId_recognitionId: {
            memberId: member.id,
            recognitionId: sourceId,
          },
        },
        MEMBER_POST: {
          memberId_memberPostId: {
            memberId: member.id,
            memberPostId: sourceId,
          },
        },
        FELLOWSHIP_POST: {
          memberId_fellowshipPostId: {
            memberId: member.id,
            fellowshipPostId: sourceId,
          },
        },
        GROUP_POST: {
          memberId_groupPostId: { memberId: member.id, groupPostId: sourceId },
        },
        DEPARTMENT_POST: {
          memberId_departmentPostId: {
            memberId: member.id,
            departmentPostId: sourceId,
          },
        },
      }[type];
      const existing = await this.prisma.feedReaction.findUnique({
        where,
        select: { reaction: true },
      });
      await this.prisma.feedReaction.upsert({
        where,
        create: { memberId: member.id, ...source, reaction },
        update: { reaction },
      });
      if (
        existing?.reaction !== reaction &&
        visible.author &&
        visible.author.userId !== userId &&
        (type === FeedType.MEMBER_POST || type === FeedType.FELLOWSHIP_POST)
      ) {
        await this.notifications.reacted({
          recipientUserId: visible.author.userId,
          actorMemberId: member.id,
          actorName: memberName(member),
          kind: type,
          id: sourceId,
          fellowshipId: visible.fellowshipId,
        });
      }
    } else {
      await this.prisma.feedReaction.deleteMany({
        where: { memberId: member.id, ...source },
      });
    }
  }

  /**
   * Who reacted to a feed item the member can see, and with what, grouped by reaction and then
   * by name. Members who left, or who are blocked either way, aren't listed.
   */
  async listReactions(userId: string, type: FeedType, sourceId: string) {
    const member = await requireNamedMember(this.prisma, userId);
    await this.visibleItem(member, type, sourceId);
    const rows = await this.prisma.feedReaction.findMany({
      where: {
        [reactionSource[type]]: sourceId,
        member: { user: ACTIVE_USER, ...notBlockedBy(userId) },
      },
      orderBy: [
        { reaction: 'asc' },
        { member: { firstName: 'asc' } },
        { member: { lastName: 'asc' } },
      ],
      take: REACTOR_LIMIT,
      select: {
        reaction: true,
        memberId: true,
        member: { select: { ...memberNameSelect, photoUrl: true } },
      },
    });
    return rows.map((row) => ({
      reaction: row.reaction,
      member: {
        id: row.memberId,
        displayName: memberName(row.member),
        photoUrl: row.member.photoUrl ?? null,
      },
      isMe: row.memberId === member.id,
    }));
  }

  /** The feed item if the member may see it, including its author for notifications. */
  private async visibleItem(
    member: { id: string },
    type: FeedType,
    sourceId: string,
  ) {
    let visible: {
      id: string;
      fellowshipId?: string;
      author?: { userId: string };
    } | null = null;
    switch (type) {
      case FeedType.ANNOUNCEMENT:
        visible = await this.prisma.announcement.findFirst({
          where: { id: sourceId, status: 'PUBLISHED' },
          select: { id: true },
        });
        break;
      case FeedType.RECOGNITION:
        visible = await this.prisma.recognition.findFirst({
          where: { id: sourceId, hiddenForPrivateGroup: false },
          select: { id: true },
        });
        break;
      case FeedType.MEMBER_POST:
        visible = await this.prisma.memberPost.findFirst({
          where: { id: sourceId, author: { user: ACTIVE_USER } },
          select: { id: true, author: { select: { userId: true } } },
        });
        break;
      case FeedType.FELLOWSHIP_POST:
        visible = await this.prisma.fellowshipPost.findFirst({
          where: {
            id: sourceId,
            fellowshipId: { in: await this.memberFellowshipIds(member.id) },
            parentId: null,
            author: { user: ACTIVE_USER },
          },
          select: {
            id: true,
            fellowshipId: true,
            author: { select: { userId: true } },
          },
        });
        break;
      case FeedType.GROUP_POST:
        // Members and the leader of the group, as on its wall.
        visible = await this.prisma.groupPost.findFirst({
          where: {
            id: sourceId,
            parentId: null,
            author: { user: ACTIVE_USER },
            group: {
              archivedAt: null,
              OR: [
                { members: { some: { memberId: member.id } } },
                { leaderMemberId: member.id },
              ],
            },
          },
          select: { id: true, author: { select: { userId: true } } },
        });
        break;
      case FeedType.DEPARTMENT_POST:
        visible = await this.prisma.departmentPost.findFirst({
          where: {
            id: sourceId,
            parentId: null,
            author: { user: ACTIVE_USER },
            department: {
              OR: [
                { memberships: { some: { memberId: member.id } } },
                { leaderMemberId: member.id },
              ],
            },
          },
          select: { id: true, author: { select: { userId: true } } },
        });
        break;
    }
    if (!visible) throw new NotFoundException('Feed item not found');
    return visible;
  }

  private commentableSource(type: FeedType, sourceId: string) {
    if (!(type in commentSource))
      throw new BadRequestException('Comments are not available for this item');
    return { [commentSource[type as CommentableType]]: sourceId };
  }

  private presentComment(
    comment: {
      id: string;
      body: string;
      createdAt: Date;
      memberId: string;
      member: NamedMember & { photoUrl?: string | null };
    },
    viewerMemberId: string,
    canModerate: boolean,
    reactions: {
      counts?: Record<FeedReactionType, number>;
      mine?: FeedReactionType | null;
    } = {},
  ) {
    return {
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt,
      reactionCounts: reactions.counts ?? emptyReactionCounts(),
      myReaction: reactions.mine ?? null,
      author: {
        id: comment.memberId,
        displayName: memberName(comment.member),
        photoUrl: comment.member.photoUrl ?? null,
      },
      isOwner: comment.memberId === viewerMemberId,
      canDelete: canModerate || comment.memberId === viewerMemberId,
    };
  }

  /** Comments on a feed item, oldest first; `before` loads the page ahead of a given comment. */
  async listComments(
    userId: string,
    type: FeedType,
    sourceId: string,
    query: CommentQueryDto,
    asModerator = false,
  ) {
    const source = this.commentableSource(type, sourceId);
    const member = await requireNamedMember(this.prisma, userId);
    const visible = await this.visibleItem(member, type, sourceId);
    const pageSize = query.limit ?? COMMENT_PAGE_SIZE;
    const anchor = query.before
      ? await this.prisma.feedComment.findFirst({
          where: { id: query.before, ...source },
          select: { createdAt: true, id: true },
        })
      : null;
    const rows = await this.prisma.feedComment.findMany({
      where: {
        ...source,
        ...(anchor
          ? {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
        member: { user: ACTIVE_USER, ...notBlockedBy(userId) },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: pageSize + 1,
      select: {
        id: true,
        body: true,
        createdAt: true,
        memberId: true,
        member: {
          select: {
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
            photoUrl: true,
          },
        },
      },
    });
    const isPostOwner = visible.author?.userId === userId;
    const page = rows.slice(0, pageSize).reverse();
    const ids = page.map((comment) => comment.id);
    const [counts, mine] = ids.length
      ? await Promise.all([
          this.prisma.feedCommentReaction.groupBy({
            by: ['commentId', 'reaction'],
            where: { commentId: { in: ids } },
            _count: { _all: true },
          }),
          this.prisma.feedCommentReaction.findMany({
            where: { commentId: { in: ids }, memberId: member.id },
            select: { commentId: true, reaction: true },
          }),
        ])
      : [[], []];
    const countsById = new Map<string, Record<FeedReactionType, number>>();
    for (const row of counts) {
      const entry = countsById.get(row.commentId) ?? emptyReactionCounts();
      entry[row.reaction] = row._count._all;
      countsById.set(row.commentId, entry);
    }
    const mineById = new Map(mine.map((row) => [row.commentId, row.reaction]));
    return {
      items: page.map((comment) =>
        this.presentComment(comment, member.id, asModerator || isPostOwner, {
          counts: countsById.get(comment.id),
          mine: mineById.get(comment.id),
        }),
      ),
      hasEarlier: rows.length > pageSize,
    };
  }

  async createComment(
    userId: string,
    type: FeedType,
    sourceId: string,
    body: string,
  ) {
    const source = this.commentableSource(type, sourceId);
    const member = await requireNamedMember(this.prisma, userId);
    const visible = await this.visibleItem(member, type, sourceId);
    const comment = await this.prisma.feedComment.create({
      data: { memberId: member.id, body, ...source },
      select: {
        id: true,
        body: true,
        createdAt: true,
        memberId: true,
        member: {
          select: {
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
            photoUrl: true,
          },
        },
      },
    });
    if (
      type === FeedType.MEMBER_POST &&
      visible.author &&
      visible.author.userId !== userId
    ) {
      await this.notifications.commented({
        recipientUserId: visible.author.userId,
        actorMemberId: member.id,
        actorName: memberName(member),
        kind: 'MEMBER_POST',
        id: sourceId,
        preview: withoutMentionMarkup(body),
      });
    }
    if (
      type === FeedType.ANNOUNCEMENT ||
      type === FeedType.MEMBER_POST ||
      type === FeedType.RECOGNITION
    )
      await this.notifications.mentioned({
        memberIds: mentionedMemberIds(body),
        actorMemberId: member.id,
        actorName: memberName(member),
        kind: type,
        id: sourceId,
        preview: withoutMentionMarkup(body),
        inComment: true,
      });
    return this.presentComment(comment, member.id, false);
  }

  /** The comment's author, the author of the post it is on, or a moderator may delete it. */
  async deleteComment(userId: string, commentId: string, asModerator = false) {
    const comment = await this.prisma.feedComment.findUnique({
      where: { id: commentId },
      select: {
        member: { select: { userId: true } },
        memberPost: { select: { author: { select: { userId: true } } } },
      },
    });
    const allowed =
      comment &&
      (asModerator ||
        comment.member.userId === userId ||
        comment.memberPost?.author.userId === userId);
    if (!allowed) throw new NotFoundException('Comment not found');
    await this.prisma.feedComment.delete({ where: { id: commentId } });
  }

  /** Adds, changes or (with null) removes the member's reaction to a comment. */
  async setCommentReaction(
    userId: string,
    commentId: string,
    reaction: FeedReactionType | null,
  ) {
    const member = await requireNamedMember(this.prisma, userId);
    const comment = await this.prisma.feedComment.findFirst({
      where: { id: commentId, member: { user: ACTIVE_USER } },
      select: {
        id: true,
        memberPostId: true,
        recognitionId: true,
        member: { select: { userId: true } },
      },
    });
    const source = comment?.memberPostId
      ? { type: FeedType.MEMBER_POST as const, id: comment.memberPostId }
      : comment?.recognitionId
        ? { type: FeedType.RECOGNITION as const, id: comment.recognitionId }
        : null;
    if (!comment || !source) throw new NotFoundException('Comment not found');
    await this.visibleItem(member, source.type, source.id);
    const key = { commentId_memberId: { commentId, memberId: member.id } };
    if (!reaction) {
      await this.prisma.feedCommentReaction.deleteMany({
        where: { commentId, memberId: member.id },
      });
      return;
    }
    const existing = await this.prisma.feedCommentReaction.findUnique({
      where: key,
      select: { reaction: true },
    });
    await this.prisma.feedCommentReaction.upsert({
      where: key,
      create: { commentId, memberId: member.id, reaction },
      update: { reaction },
    });
    if (!existing && comment.member.userId !== userId)
      await this.notifications.commentReacted({
        recipientUserId: comment.member.userId,
        actorName: memberName(member),
        kind: source.type,
        id: source.id,
      });
  }

  private reactionId(reaction: ReactionSource) {
    for (const type of feedTypes) {
      const sourceId = reaction[reactionSource[type]];
      if (sourceId) return `${type}:${sourceId}`;
    }
    throw new Error('Feed reaction has no source');
  }

  async deletePost(userId: string, sourceId: string, asModerator = false) {
    const result = await this.prisma.memberPost.deleteMany({
      where: asModerator
        ? { id: sourceId }
        : { id: sourceId, author: { userId } },
    });
    if (!result.count) throw new NotFoundException('Post not found');
  }

  private async memberFellowshipIds(memberId: string) {
    const [memberships, ledFellowships] = await Promise.all([
      this.prisma.fellowshipMembership.findMany({
        where: { memberId },
        select: { fellowshipId: true },
      }),
      this.prisma.fellowship.findMany({
        where: { leaderMemberId: memberId },
        select: { id: true },
      }),
    ]);
    return [
      ...new Set([
        ...memberships.map((membership) => membership.fellowshipId),
        ...ledFellowships.map((fellowship) => fellowship.id),
      ]),
    ];
  }

  private cursorWhere(cursor: FeedCursor, type: FeedType): FeedCursorWhere {
    if (cursor.createdAt === null) return { OR: [] };
    const equalDate =
      type < cursor.type
        ? [{ createdAt: new Date(cursor.createdAt) }]
        : type === cursor.type
          ? [
              {
                createdAt: new Date(cursor.createdAt),
                id: { lt: cursor.sourceId },
              },
            ]
          : [];
    return {
      OR: [{ createdAt: { lt: new Date(cursor.createdAt) } }, ...equalDate],
    };
  }

  private announcementCursorWhere(cursor: FeedCursor) {
    if (cursor.createdAt === null) {
      return { publishedAt: null, id: { lt: cursor.sourceId } };
    }
    const date = new Date(cursor.createdAt);
    const equalDate =
      FeedType.ANNOUNCEMENT < cursor.type
        ? [{ publishedAt: date }]
        : cursor.type === FeedType.ANNOUNCEMENT
          ? [{ publishedAt: date, id: { lt: cursor.sourceId } }]
          : [];
    return {
      OR: [{ publishedAt: { lt: date } }, ...equalDate, { publishedAt: null }],
    };
  }
}

/** A feed cursor, or null if any field is wrong. Announcements may have no date. */
function readFeedCursor(cursor: Record<string, unknown>): FeedCursor | null {
  const { createdAt, type, sourceId } = cursor;
  const validDate =
    createdAt === null
      ? type === FeedType.ANNOUNCEMENT
      : typeof createdAt === 'string' &&
        !Number.isNaN(new Date(createdAt).getTime());
  return validDate &&
    typeof type === 'string' &&
    feedTypes.includes(type as FeedType) &&
    typeof sourceId === 'string' &&
    isUUID(sourceId)
    ? {
        createdAt: createdAt as string | null,
        type: type as FeedType,
        sourceId,
      }
    : null;
}
