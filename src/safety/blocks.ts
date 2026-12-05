import type { Prisma } from '../generated/prisma/client';

/**
 * A member filter that leaves out anyone the viewer has blocked. Spread it into
 * an author's (or commenter's) `where`. Without a viewer it filters nothing.
 */
export function notBlockedBy(
  userId: string | null | undefined,
): Prisma.MemberWhereInput {
  return userId ? { blockedBy: { none: { blockerUserId: userId } } } : {};
}
