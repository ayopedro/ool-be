import { PrismaClient } from '../src/generated/prisma/client';
import {
  addOwnerToCommunities,
  lockOwnerMemberships,
} from '../src/members/owner-memberships';

export async function createBootstrapAdmin(
  prisma: PrismaClient,
  email: string,
  passwordHash: string,
  scopes: string[],
) {
  await prisma.$transaction(
    async (tx) => {
      await lockOwnerMemberships(tx);
      const existingAdmin = await tx.user.findFirst({
        where: {
          OR: [{ roles: { some: { name: 'admin' } } }, { isSuperAdmin: true }],
        },
        select: { id: true },
      });
      if (existingAdmin) throw new Error('An admin user already exists');

      const role = await tx.role.upsert({
        where: { name: 'admin' },
        update: {},
        create: { name: 'admin' },
      });
      const scopeIds = [];
      for (const name of scopes) {
        const scope = await tx.scope.upsert({
          where: { name },
          update: {},
          create: { name },
          select: { id: true },
        });
        scopeIds.push({ id: scope.id });
      }
      await tx.role.update({
        where: { id: role.id },
        data: { scopes: { set: scopeIds } },
      });
      await tx.user.create({
        data: {
          email,
          passwordHash,
          roles: { connect: { id: role.id } },
          emailVerified: true,
          isSuperAdmin: true,
        },
      });
    },
    { isolationLevel: 'Serializable' },
  );
}

export async function confirmExistingBootstrapAdmin(
  prisma: PrismaClient,
  email: string,
) {
  await prisma.$transaction(
    async (tx) => {
      await lockOwnerMemberships(tx);
      if (await tx.user.findFirst({ where: { isSuperAdmin: true } }))
        throw new Error('A super admin already exists; replacement is refused');
      const user = await tx.user.findUnique({
        where: { email },
        select: {
          id: true,
          isActive: true,
          emailVerified: true,
          isSuspended: true,
          roles: { select: { name: true } },
        },
      });
      if (
        !user ||
        !user.roles.some((role) => role.name === 'admin') ||
        !user.isActive ||
        !user.emailVerified ||
        user.isSuspended
      )
        throw new Error(
          'The confirmed account must be an active, verified admin',
        );
      await tx.user.update({
        where: { id: user.id },
        data: { isSuperAdmin: true },
      });
      await addOwnerToCommunities(tx, user.id);
      await tx.auditEvent.create({
        data: { action: 'confirm_bootstrap_super_admin', userId: user.id },
      });
    },
    { isolationLevel: 'Serializable' },
  );
}
