import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  effectiveScopes,
  hasRole,
  hasScope,
  roleNames,
  type AuthenticatedUser,
} from '../auth/authenticated-request';
import type {
  AccountLookupQueryDto,
  AssignRoleDto,
  AccountTypeMembersQueryDto,
  PermissionProfileDto,
} from './access.dto';
import { AccountType } from './access.dto';
import {
  describeScope,
  isKnownScope,
  SCOPE_NAMES,
} from '../auth/scope-catalog';
import { pageResult, pageWindow } from '../common/pagination';
import { retryOnConflict } from '../database/retry-on-conflict';

const catalogOrder = (name: string) => {
  const index = SCOPE_NAMES.indexOf(name as (typeof SCOPE_NAMES)[number]);
  return index === -1 ? SCOPE_NAMES.length : index;
};

function describeScopes<T extends { name: string }>(scopes: T[]) {
  return scopes
    .map(describeScope)
    .sort(
      (a, b) =>
        catalogOrder(a.name) - catalogOrder(b.name) ||
        a.name.localeCompare(b.name),
    );
}

function describeProfile<T extends { scopes: { id: string; name: string }[] }>(
  profile: T,
) {
  return { ...profile, scopes: describeScopes(profile.scopes) };
}

const userSelection = {
  id: true,
  email: true,
  isActive: true,
  emailVerified: true,
  tokenVersion: true,
  isSuperAdmin: true,
  roles: { select: { name: true, scopes: { select: { name: true } } } },
  permissionProfiles: {
    select: { id: true, scopes: { select: { name: true } } },
  },
  member: { select: { firstName: true, lastName: true } },
} as const;
const profileSelection = {
  id: true,
  name: true,
  description: true,
  scopes: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
} as const;

@Injectable()
export class AccessService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AccessService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap() {
    // Never block startup on this; `pnpm run db:seed` creates the same scopes.
    await this.syncScopes().catch((error: unknown) =>
      this.logger.error('Could not sync scopes', error),
    );
  }

  /**
   * Adds any catalog scope missing from the database, so a new scope can be
   * granted as soon as its code is deployed. Extra scopes are only logged:
   * deleting them would silently remove them from existing profiles.
   */
  async syncScopes() {
    const { count } = await this.prisma.scope.createMany({
      data: SCOPE_NAMES.map((name) => ({ name })),
      skipDuplicates: true,
    });
    if (count) this.logger.log(`Added ${count} missing scope(s)`);
    const unknown = (
      await this.prisma.scope.findMany({ select: { name: true } })
    ).filter(({ name }) => !isKnownScope(name));
    if (unknown.length)
      this.logger.warn(
        `Scopes not in the catalog: ${unknown.map(({ name }) => name).join(', ')}`,
      );
  }

  async profiles() {
    const profiles = await this.prisma.permissionProfile.findMany({
      select: profileSelection,
      orderBy: { name: 'asc' },
    });
    return profiles.map(describeProfile);
  }

  async scopes() {
    return describeScopes(
      await this.prisma.scope.findMany({ select: { id: true, name: true } }),
    );
  }

  async users(query: AccountLookupQueryDto) {
    const escape = (value: string) => value.replace(/[\\%_]/g, '\\$&');
    const term = query.search?.trim() ?? '';
    const where: Prisma.UserWhereInput = !term
      ? { member: { isNot: null } }
      : {
          OR: [
            { email: { contains: escape(term), mode: 'insensitive' } },
            {
              member: {
                AND: term.split(/\s+/).map((part) => ({
                  OR: [
                    {
                      firstName: {
                        contains: escape(part),
                        mode: 'insensitive',
                      },
                    },
                    {
                      lastName: { contains: escape(part), mode: 'insensitive' },
                    },
                  ],
                })),
              },
            },
          ],
        };
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          member: { select: { firstName: true, lastName: true } },
          roles: { select: { name: true } },
          permissionProfiles: { select: { name: true } },
        },
        orderBy: term
          ? [{ email: 'asc' }, { id: 'asc' }]
          : [
              { member: { firstName: 'asc' } },
              { member: { lastName: 'asc' } },
              { id: 'asc' },
            ],
        ...pageWindow(query),
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      ...pageResult(
        users.map(({ id, email, member, roles, permissionProfiles }) => ({
          id,
          email,
          firstName: member?.firstName ?? null,
          lastName: member?.lastName ?? null,
          role: roleNames({ roles })[0],
          roles: roleNames({ roles }),
          permissionProfiles: permissionProfiles.map(({ name }) => name),
        })),
        total,
        query,
      ),
    };
  }

  async accountTypeCounts() {
    const [member, worker, admin, owner] = await Promise.all([
      ...[AccountType.MEMBER, AccountType.WORKER, AccountType.ADMIN].map(
        (name) =>
          this.prisma.user.count({
            where: { isSuperAdmin: false, roles: { some: { name } } },
          }),
      ),
      this.prisma.user.count({ where: { isSuperAdmin: true } }),
    ]);
    return { member, worker, admin, owner };
  }

  async accountTypeUsers(type: AccountType, query: AccountTypeMembersQueryDto) {
    // Every word has to match a first name, last name or email: "grace hughes" finds Grace Hughes.
    const words = (query.search ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
    const where: Prisma.UserWhereInput = {
      ...(type === AccountType.OWNER
        ? { isSuperAdmin: true }
        : { isSuperAdmin: false, roles: { some: { name: type } } }),
      AND: words.map((word) => ({
        OR: [
          { email: { contains: word, mode: 'insensitive' } },
          { member: { firstName: { contains: word, mode: 'insensitive' } } },
          { member: { lastName: { contains: word, mode: 'insensitive' } } },
        ],
      })),
    };
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          member: { select: { firstName: true, lastName: true } },
          permissionProfiles: {
            select: { name: true },
            orderBy: { name: 'asc' },
          },
        },
        orderBy: [
          { member: { firstName: 'asc' } },
          { member: { lastName: 'asc' } },
          { id: 'asc' },
        ],
        ...pageWindow(query),
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      ...pageResult(
        users.map(({ id, email, member, permissionProfiles }) => ({
          id,
          email,
          name:
            [member?.firstName, member?.lastName].filter(Boolean).join(' ') ||
            'Name not provided',
          permissionProfiles: permissionProfiles.map(({ name }) => name),
        })),
        total,
        query,
      ),
    };
  }

  async user(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        isSuperAdmin: true,
        roles: { select: { name: true } },
        permissionProfiles: { select: { id: true, name: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return {
      id: user.id,
      role: roleNames(user)[0],
      roles: roleNames(user),
      isSuperAdmin: user.isSuperAdmin,
      permissionProfiles: user.permissionProfiles,
    };
  }

  private async transaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    try {
      return await retryOnConflict(() =>
        this.prisma.$transaction(operation, {
          isolationLevel: 'Serializable',
        }),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ConflictException('Profile name already exists');
        if (error.code === 'P2034')
          throw new ConflictException(
            'Concurrent access change; retry the request',
          );
      }
      throw error;
    }
  }

  /**
   * A profile the actor may change: it exists, and isn't one they hold themselves, so no one
   * can widen their own access. The super admin may edit theirs: they hold every scope anyway.
   */
  private async othersProfile(
    tx: Prisma.TransactionClient,
    actorId: string,
    id: string,
    verb: 'edit' | 'delete',
  ) {
    const manager = await this.manager(tx, actorId);
    const profile = await tx.permissionProfile.findUnique({
      where: { id },
      select: profileSelection,
    });
    if (!profile) throw new NotFoundException('Profile not found');
    const ownSuperAdmin = verb === 'edit' && manager.isSuperAdmin;
    if (
      !ownSuperAdmin &&
      manager.permissionProfiles.some((held) => held.id === id)
    )
      throw new ForbiddenException(
        `Cannot ${verb} your own profile. Ask another admin who holds all of its permissions, or the super admin`,
      );
    return { manager, profile };
  }

  private async manager(tx: Prisma.TransactionClient, id: string) {
    const user = await tx.user.findUnique({
      where: { id },
      select: userSelection,
    });
    if (!user?.isActive || !user.emailVerified)
      throw new ForbiddenException(
        'Your account must be active with a verified email',
      );
    if (!hasRole(user, 'admin') || !hasScope(user, 'access:manage'))
      throw new ForbiddenException('You need the "Manage access" permission');
    return user;
  }

  private assertCanManage(
    manager: AuthenticatedUser,
    scopes: { name: string }[],
  ) {
    const missing = [
      ...new Set(
        scopes
          .filter((scope) => !hasScope(manager, scope.name))
          .map((scope) => scope.name),
      ),
    ];
    if (missing.length)
      throw new ForbiddenException(
        `You can only grant or remove permissions you hold. You don't have: ${missing
          .map((name) => describeScope({ name }).label)
          .join(', ')}`,
      );
  }

  private async requestedScopes(tx: Prisma.TransactionClient, ids: string[]) {
    const scopes = await tx.scope.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    if (scopes.length !== ids.length)
      throw new BadRequestException('Unknown scope');
    return scopes;
  }

  create(actorId: string, dto: PermissionProfileDto) {
    return this.transaction(async (tx) => {
      const manager = await this.manager(tx, actorId);
      const scopes = await this.requestedScopes(tx, dto.scopeIds);
      this.assertCanManage(manager, scopes);
      const created = await tx.permissionProfile.create({
        data: {
          name: dto.name.trim(),
          description: dto.description,
          scopes: { connect: scopes.map(({ id }) => ({ id })) },
        },
        select: profileSelection,
      });
      return describeProfile(created);
    });
  }

  update(actorId: string, id: string, dto: PermissionProfileDto) {
    return this.transaction(async (tx) => {
      const { manager, profile } = await this.othersProfile(
        tx,
        actorId,
        id,
        'edit',
      );
      const scopes = await this.requestedScopes(tx, dto.scopeIds);
      this.assertCanManage(manager, [...profile.scopes, ...scopes]);
      const updated = await tx.permissionProfile.update({
        where: { id },
        data: {
          name: dto.name.trim(),
          description: dto.description ?? null,
          scopes: { set: scopes.map(({ id }) => ({ id })) },
        },
        select: profileSelection,
      });
      return describeProfile(updated);
    });
  }

  remove(actorId: string, id: string) {
    return this.transaction(async (tx) => {
      const { manager, profile } = await this.othersProfile(
        tx,
        actorId,
        id,
        'delete',
      );
      this.assertCanManage(manager, profile.scopes);
      if (
        await tx.user.count({ where: { permissionProfiles: { some: { id } } } })
      ) {
        throw new ConflictException('Profile is assigned to users');
      }
      await tx.permissionProfile.delete({ where: { id } });
      return { id, name: profile.name };
    });
  }

  assign(actorId: string, userId: string, dto: AssignRoleDto) {
    return this.transaction(async (tx) => {
      const manager = await this.manager(tx, actorId);
      if (actorId === userId)
        throw new ForbiddenException('Cannot change your own role');
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: userSelection,
      });
      if (!target) throw new NotFoundException('User not found');
      if (
        target.roles.length !== 1 ||
        target.roles.some(
          (role) => !['admin', 'member', 'worker'].includes(role.name),
        )
      )
        throw new ConflictException('Unsupported user role');
      const names = [...new Set(dto.roles ?? (dto.role ? [dto.role] : []))];
      if (names.length !== 1)
        throw new BadRequestException('Choose exactly one account type');
      const wantsAdmin = names.includes('admin');
      if (target.isSuperAdmin && !wantsAdmin)
        throw new ForbiddenException('Cannot demote the super admin');
      this.assertCanManage(
        manager,
        target.isSuperAdmin
          ? target.permissionProfiles.flatMap((profile) => profile.scopes)
          : effectiveScopes(target),
      );
      const roles = await tx.role.findMany({
        where: { name: { in: names } },
        select: { id: true, scopes: { select: { name: true } } },
      });
      if (!names.length || roles.length !== names.length)
        throw new ConflictException('System role not found');
      const profileIds =
        dto.permissionProfileIds ??
        (dto.permissionProfileId ? [dto.permissionProfileId] : []);
      if (dto.permissionProfileIds && dto.permissionProfileId)
        throw new BadRequestException('Use permissionProfileIds');
      let profiles: {
        id: string;
        name: string;
        scopes: { id: string; name: string }[];
      }[] = [];
      if (wantsAdmin) {
        if (!profileIds.length && !target.isSuperAdmin)
          throw new BadRequestException(
            'Admin requires at least one permission profile',
          );
        profiles = await tx.permissionProfile.findMany({
          where: { id: { in: profileIds } },
          select: {
            id: true,
            name: true,
            scopes: { select: { id: true, name: true } },
          },
        });
        if (profiles.length !== profileIds.length)
          throw new NotFoundException('Permission profile not found');
        this.assertCanManage(
          manager,
          profiles.flatMap((profile) => profile.scopes),
        );
      } else {
        if (profileIds.length)
          throw new BadRequestException(
            'Only admins can have permission profiles',
          );
        this.assertCanManage(
          manager,
          roles.flatMap((role) => role.scopes),
        );
        if (hasRole(target, 'admin')) {
          const admins = await tx.user.count({
            where: { roles: { some: { name: 'admin' } } },
          });
          const activeAdmins =
            target.isActive && target.emailVerified
              ? await tx.user.count({
                  where: {
                    roles: { some: { name: 'admin' } },
                    isActive: true,
                    emailVerified: true,
                  },
                })
              : 2;
          if (admins <= 1 || activeAdmins <= 1)
            throw new ConflictException('Cannot remove the last admin');
        }
      }
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          roles: { set: roles.map(({ id }) => ({ id })) },
          permissionProfiles: { set: profiles.map(({ id }) => ({ id })) },
        },
        select: {
          id: true,
          isSuperAdmin: true,
          roles: { select: { name: true } },
          permissionProfiles: { select: { id: true, name: true } },
        },
      });
      return {
        id: user.id,
        role: roleNames(user)[0],
        roles: roleNames(user),
        isSuperAdmin: user.isSuperAdmin,
        permissionProfiles: user.permissionProfiles,
      };
    });
  }
}
