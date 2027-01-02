import type { FeedReactionType } from '../generated/prisma/enums';

/** No reactions yet: every kind at zero. */
export function emptyReactionCounts(): Record<FeedReactionType, number> {
  return { LIKE: 0, LOVE: 0, PRAY: 0, CELEBRATE: 0, LAUGH: 0 };
}

/** The columns on a reaction that point at a post on a wall. */
export type WallReactionColumn =
  'fellowshipPostId' | 'groupPostId' | 'departmentPostId';

type ReactionRows = {
  feedReaction: {
    groupBy(args: unknown): Promise<unknown>;
    findMany(args: unknown): Promise<unknown>;
  };
};

/**
 * Reaction counts for some wall posts, and which reaction the viewer gave each, by post id.
 * The reactions are the feed's, so the same picker and "who reacted" list work everywhere.
 */
export async function wallPostReactions(
  prisma: ReactionRows,
  column: WallReactionColumn,
  postIds: string[],
  viewerUserId?: string,
) {
  const counts = new Map<string, Record<FeedReactionType, number>>();
  const mine = new Map<string, FeedReactionType>();
  if (!postIds.length) return { counts, mine };
  const [grouped, own] = (await Promise.all([
    prisma.feedReaction.groupBy({
      by: [column, 'reaction'],
      where: { [column]: { in: postIds } },
      _count: { _all: true },
    }),
    viewerUserId
      ? prisma.feedReaction.findMany({
          where: {
            [column]: { in: postIds },
            member: { userId: viewerUserId },
          },
          select: { [column]: true, reaction: true },
        })
      : Promise.resolve([]),
  ])) as [
    (Record<string, string | null> & {
      reaction: FeedReactionType;
      _count: { _all: number };
    })[],
    (Record<string, string | null> & { reaction: FeedReactionType })[],
  ];
  for (const row of grouped) {
    const id = row[column];
    if (!id) continue;
    const entry = counts.get(id) ?? emptyReactionCounts();
    entry[row.reaction] = row._count._all;
    counts.set(id, entry);
  }
  for (const row of own) {
    const id = row[column];
    if (id) mine.set(id, row.reaction);
  }
  return { counts, mine };
}
