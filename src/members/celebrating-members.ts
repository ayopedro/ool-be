import { ACTIVE_USER } from '../auth/active-user';
import type { PrismaService } from '../database/prisma.service';
import { birthdayOf } from '../personal-data/birth-date';

/**
 * Active members who chose to share their birthday or anniversary with the
 * church, ready for upcomingCelebrations.
 */
export async function celebratingMembers(
  prisma: Pick<PrismaService, 'member'>,
) {
  const members = await prisma.member.findMany({
    where: {
      celebrationsVisible: true,
      user: { deletedAt: null, ...ACTIVE_USER },
      OR: [{ birthMonth: { not: null } }, { weddingDate: { not: null } }],
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      title: true,
      addressByTitle: true,
      birthMonth: true,
      birthDay: true,
      weddingDate: true,
      spouseId: true,
    },
  });
  return members.map((member) => ({
    ...member,
    dateOfBirth: birthdayOf(member),
  }));
}
