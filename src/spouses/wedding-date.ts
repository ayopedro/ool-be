import { BadRequestException } from '@nestjs/common';

/**
 * A couple shares one wedding date. Whichever of them has set it gives it to the other; if both
 * have and they differ, an admin has to correct one first, since members can't change it.
 */
export function sharedWeddingDate(mine: Date | null, theirs: Date | null) {
  if (mine && theirs && mine.getTime() !== theirs.getTime())
    throw new BadRequestException(
      'Your wedding dates don’t match. Ask an admin to correct one of them first.',
    );
  return mine ?? theirs;
}
