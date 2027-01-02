import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import { memberNameSelect } from './member-name';

/**
 * The signed-in person's member profile, with what's needed to show their name. Someone without
 * one (an admin-only account, say) can't post or react: 403.
 */
export async function requireNamedMember(
  prisma: Pick<PrismaService, 'member'>,
  userId: string,
) {
  const member = await prisma.member.findUnique({
    where: { userId },
    select: { id: true, ...memberNameSelect },
  });
  if (!member) throw new ForbiddenException('A member profile is required');
  return member;
}
