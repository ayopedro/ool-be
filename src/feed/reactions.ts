import type { FeedReactionType } from '../generated/prisma/enums';

/** No reactions yet: every kind at zero. */
export function emptyReactionCounts(): Record<FeedReactionType, number> {
  return { LIKE: 0, LOVE: 0, PRAY: 0, CELEBRATE: 0, LAUGH: 0 };
}
