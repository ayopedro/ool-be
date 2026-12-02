import { Prisma } from '../generated/prisma/client';

type CommunityKind = 'group' | 'department' | 'fellowship';

export async function lockOwnerMemberships(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(76820261217)`;
}

export async function addOwnersToCommunity(
  tx: Prisma.TransactionClient,
  kind: CommunityKind,
  id: string,
) {
  const owners = await tx.member.findMany({
    where: { user: { isSuperAdmin: true } },
    select: { id: true },
  });
  if (!owners.length) return;
  if (kind === 'group') {
    await tx.groupMember.createMany({
      data: owners.map(({ id: memberId }) => ({ groupId: id, memberId })),
      skipDuplicates: true,
    });
  } else if (kind === 'department') {
    await tx.departmentMembership.createMany({
      data: owners.map(({ id: memberId }) => ({ departmentId: id, memberId })),
      skipDuplicates: true,
    });
  } else {
    await tx.fellowshipMembership.createMany({
      data: owners.map(({ id: memberId }) => ({ fellowshipId: id, memberId })),
      skipDuplicates: true,
    });
  }
}

export async function addOwnerToCommunities(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const member = await tx.member.findUnique({
    where: { userId },
    select: { id: true, user: { select: { isSuperAdmin: true } } },
  });
  if (!member?.user.isSuperAdmin) return;
  const [groups, departments, fellowships] = await Promise.all([
    tx.group.findMany({ select: { id: true } }),
    tx.department.findMany({ select: { id: true } }),
    tx.fellowship.findMany({ select: { id: true } }),
  ]);
  if (groups.length)
    await tx.groupMember.createMany({
      data: groups.map(({ id }) => ({ groupId: id, memberId: member.id })),
      skipDuplicates: true,
    });
  if (departments.length)
    await tx.departmentMembership.createMany({
      data: departments.map(({ id }) => ({
        departmentId: id,
        memberId: member.id,
      })),
      skipDuplicates: true,
    });
  if (fellowships.length)
    await tx.fellowshipMembership.createMany({
      data: fellowships.map(({ id }) => ({
        fellowshipId: id,
        memberId: member.id,
      })),
      skipDuplicates: true,
    });
  await Promise.all([
    tx.groupJoinRequest.deleteMany({ where: { memberId: member.id } }),
    tx.departmentJoinRequest.deleteMany({ where: { memberId: member.id } }),
    tx.fellowshipMembershipRequest.deleteMany({
      where: { memberId: member.id },
    }),
  ]);
}
