import type { PrismaService } from '../database/prisma.service';

/** What a department query selects to tell whether someone leads it. */
export const departmentLeaderSelect = {
  leaderUserId: true,
  leader: { select: { member: { select: { userId: true } } } },
} as const;

type LedDepartment = {
  leaderUserId: string | null;
  leader: { member: { userId: string } | null } | null;
};

/** Whether this user leads the department, directly or through the leader's member profile. */
export function leadsDepartment(
  department: LedDepartment | null | undefined,
  userId: string,
) {
  return Boolean(
    department &&
    (department.leaderUserId === userId ||
      department.leader?.member?.userId === userId),
  );
}

/**
 * Whether a user is in, or leads, the department with this slug (such as the prayer or follow-up
 * team). Neither when there's no such department.
 */
export async function departmentRole(
  prisma: Pick<PrismaService, 'department'>,
  slug: string,
  userId: string,
) {
  const department = await prisma.department.findFirst({
    where: { slug, archived: false },
    select: {
      ...departmentLeaderSelect,
      memberships: {
        where: { member: { userId } },
        select: { memberId: true },
        take: 1,
      },
    },
  });
  return {
    isDepartmentMember: Boolean(department?.memberships.length),
    isDepartmentLeader: leadsDepartment(department, userId),
  };
}
