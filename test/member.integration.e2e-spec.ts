import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthController } from '../src/auth/auth.controller';
import { AuthFlowService } from '../src/auth/auth-flow.service';
import { AuthService } from '../src/auth/auth.service';
import { PASSWORD_HASH_OPTIONS } from '../src/auth/auth.constants';
import { LoginDto } from '../src/auth/login.dto';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { MemberController } from '../src/members/member.controller';
import {
  AdminMemberQueryDto,
  CelebrationQueryDto,
  MemberQueryDto,
  UpdateMemberDto,
  UpdateOwnMemberDto,
  UpdateSuspensionDto,
} from '../src/members/member.dto';
import { MemberService } from '../src/members/member.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { sealBirthDate } from '../src/personal-data/birth-date';

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
const secret = 'member-test-access-secret';
const suffix = randomUUID();
const password = 'integration-password';

Reflect.defineMetadata('design:paramtypes', [MemberService], MemberController);
Reflect.defineMetadata('design:paramtypes', [PrismaService], MemberService);
for (const [method, types] of Object.entries({
  list: [Object, MemberQueryDto],
  celebrations: [Object, CelebrationQueryDto],
  own: [Object],
  updateOwn: [Object, UpdateOwnMemberDto],
  adminList: [Object, AdminMemberQueryDto],
  overview: [Object],
  update: [Object, String, UpdateMemberDto],
  suspension: [Object, String, UpdateSuspensionDto],
})) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    MemberController.prototype,
    method,
  );
}
Reflect.defineMetadata(
  'design:paramtypes',
  [AuthService, AuthFlowService],
  AuthController,
);
Reflect.defineMetadata(
  'design:paramtypes',
  [LoginDto],
  AuthController.prototype,
  'login',
);

describe.skipIf(!databaseUrl || !redisUrl)(
  'member directory with PostgreSQL',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let memberId: string;
    let memberUserId: string;
    let adminUserId: string;
    let guestUserId: string;
    let guestRoleId: string;
    let memberToken: string;
    let adminToken: string;
    let adminRoleId: string;
    let addedScopes: string[] = [];
    let createdScopes: string[] = [];
    const memberEmail = `member-${suffix}@example.test`;
    const adminEmail = `admin-${suffix}@example.test`;
    const firstName = `Alex-${suffix}`;
    const dob = `${new Date().getUTCFullYear() - 30}-01-01`;

    beforeAll(async () => {
      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('REDIS_URL', redisUrl);
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('JWT_ACCESS_SECRET', secret);
      vi.stubEnv('JWT_REFRESH_SECRET', 'member-test-refresh-secret');
      vi.stubEnv('AUTH_CODE_SECRET', 'member-test-code-secret');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
      vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      const adminRole = await prisma.role.upsert({
        where: { name: 'admin' },
        create: { name: 'admin' },
        update: {},
        include: { scopes: true },
      });
      adminRoleId = adminRole.id;
      const memberRole = await prisma.role.upsert({
        where: { name: 'member' },
        create: { name: 'member' },
        update: {},
      });
      const scopeNames = ['member:read', 'member:edit'];
      const existing = await prisma.scope.findMany({
        where: { name: { in: scopeNames } },
      });
      createdScopes = scopeNames.filter(
        (name) => !existing.some((scope) => scope.name === name),
      );
      addedScopes = scopeNames.filter(
        (name) => !adminRole.scopes.some((scope) => scope.name === name),
      );
      await prisma.role.update({
        where: { id: adminRole.id },
        data: {
          scopes: {
            connectOrCreate: [
              {
                where: { name: 'member:read' },
                create: { name: 'member:read' },
              },
              {
                where: { name: 'member:edit' },
                create: { name: 'member:edit' },
              },
            ],
          },
        },
      });
      const member = await prisma.user.create({
        data: {
          email: memberEmail,
          roles: { connect: { id: memberRole.id } },
          isActive: true,
          emailVerified: true,
          passwordHash: await argon2.hash(password, PASSWORD_HASH_OPTIONS),
          member: {
            create: {
              firstName,
              lastName: 'Example',
              gender: 'FEMALE',
              ageBand: 'AGE_55_PLUS',
              ...sealBirthDate(new Date(`${dob}T00:00:00Z`)),
            },
          },
        },
        include: { member: true },
      });
      memberId = member.member!.id;
      memberUserId = member.id;
      const admin = await prisma.user.create({
        data: {
          email: adminEmail,
          roles: { connect: { id: adminRole.id } },
          emailVerified: true,
        },
      });
      adminUserId = admin.id;
      const guestRole = await prisma.role.create({
        data: {
          name: `guest-${suffix}`,
          scopes: { connect: { name: 'member:read' } },
        },
      });
      guestRoleId = guestRole.id;
      const guest = await prisma.user.create({
        data: {
          email: `guest-${suffix}@example.test`,
          roles: { connect: { id: guestRoleId } },
          emailVerified: true,
        },
      });
      guestUserId = guest.id;
      memberToken = sign({ sub: member.id, type: 'access', ver: 0 }, secret, {
        expiresIn: '5m',
      });
      adminToken = sign({ sub: admin.id, type: 'access', ver: 0 }, secret, {
        expiresIn: '5m',
      });
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(prisma)
        .overrideProvider(AuthEmailProcessor)
        .useValue({})
        .compile();
      app = module.createNestApplication();
      await app.init();
    });

    afterAll(async () => {
      if (app) await app.close();
      if (prisma) {
        await prisma.auditEvent.deleteMany({
          where: {
            userId: {
              in: [memberUserId, adminUserId, guestUserId].filter(Boolean),
            },
          },
        });
        await prisma.user.deleteMany({
          where: {
            id: {
              in: [memberUserId, adminUserId, guestUserId].filter(Boolean),
            },
          },
        });
        if (guestRoleId)
          await prisma.role.delete({ where: { id: guestRoleId } });
        if (adminRoleId && addedScopes.length) {
          await prisma.role.update({
            where: { id: adminRoleId },
            data: {
              scopes: { disconnect: addedScopes.map((name) => ({ name })) },
            },
          });
        }
        await prisma.scope.deleteMany({
          where: { name: { in: createdScopes }, roles: { none: {} } },
        });
        await prisma.$disconnect();
      }
      vi.unstubAllEnvs();
    });

    it('rejects suspending self or another admin, but permits reinstatement', async () => {
      const own = await prisma.member.create({
        data: { userId: adminUserId, firstName: 'Admin', lastName: 'Self' },
      });
      const other = await prisma.user.create({
        data: {
          email: `other-admin-${suffix}@example.test`,
          roles: { connect: { id: adminRoleId } },
          emailVerified: true,
          member: { create: { firstName: 'Other', lastName: 'Admin' } },
        },
        include: { member: true },
      });
      try {
        for (const id of [own.id, other.member!.id]) {
          await request(app.getHttpServer())
            .patch(`/members/admin/${id}/suspension`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ isSuspended: true })
            .expect(403);
        }
        await prisma.user.update({
          where: { id: other.id },
          data: { isSuspended: true },
        });
        await request(app.getHttpServer())
          .patch(`/members/admin/${other.member!.id}/suspension`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ isSuspended: false })
          .expect(200);
        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: other.id } }))
            .isSuspended,
        ).toBe(false);
      } finally {
        await prisma.user.delete({ where: { id: other.id } });
        await prisma.member.delete({ where: { id: own.id } });
      }
    });

    it('enforces projection, consent, scopes, self-editing and suspension', async () => {
      const server = app.getHttpServer();
      const auth = (token: string) => `Bearer ${token}`;
      const guestToken = sign(
        { sub: guestUserId, type: 'access', ver: 0 },
        secret,
        { expiresIn: '5m' },
      );
      await request(server)
        .get('/members')
        .set('Authorization', auth(guestToken))
        .expect(403);
      await request(server)
        .get('/members/admin')
        .set('Authorization', auth(guestToken))
        .expect(403);
      const list = await request(server)
        .get(`/members?search=${firstName}%20Example`)
        .set('Authorization', auth(memberToken))
        .expect(200);
      expect(list.body.data.data).toHaveLength(1);
      expect(list.body.data.data[0]).toMatchObject({
        id: memberId,
        ageBand: null,
        gender: 'FEMALE',
      });
      expect(list.body.data.data[0]).not.toHaveProperty('lastLogin');
      expect(list.body.data.data[0]).not.toHaveProperty('dateOfBirth');
      const own = await request(server)
        .get('/members/me')
        .set('Authorization', auth(memberToken))
        .expect(200);
      expect(own.body.data).toMatchObject({
        dateOfBirth: dob,
        ageBand: 'AGE_25_34',
      });
      expect(own.body.data).not.toHaveProperty('ageVisible');
      const cleared = await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ dateOfBirth: null })
        .expect(200);
      expect(cleared.body.data).toMatchObject({
        dateOfBirth: null,
        ageBand: null,
      });
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ dateOfBirth: dob })
        .expect(200);
      const today = new Date().toISOString().slice(0, 10);
      const weddingDate = `${today.endsWith('-02-29') ? '2016' : '2015'}${today.slice(4)}`;
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ weddingDate })
        .expect(200);
      const celebrationsFor = async () =>
        (
          await request(server)
            .get(`/members/celebrations?days=0&from=${today}`)
            .set('Authorization', auth(memberToken))
            .expect(200)
        ).body.data.filter(
          (item: { memberId: string }) => item.memberId === memberId,
        );
      expect(await celebrationsFor()).toEqual([]);
      const optedIn = await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ celebrationsVisible: true })
        .expect(200);
      expect(optedIn.body.data).toMatchObject({
        weddingDate,
        celebrationsVisible: true,
      });
      const visible = await celebrationsFor();
      expect(visible).toEqual([
        expect.objectContaining({
          type: 'WEDDING_ANNIVERSARY',
          date: today,
          daysAway: 0,
        }),
      ]);
      expect(JSON.stringify(visible)).not.toContain(weddingDate.slice(0, 4));
      await request(server)
        .get('/members/celebrations')
        .set('Authorization', auth(guestToken))
        .expect(403);
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ weddingDate: null, celebrationsVisible: false })
        .expect(200);
      const hiddenSummary = await request(server)
        .get('/members/admin/overview')
        .set('Authorization', auth(adminToken))
        .expect(200);
      const initialCount =
        hiddenSummary.body.data.ageBands.find(
          (band: { ageBand: string }) => band.ageBand === 'AGE_25_34',
        )?._count._all ?? 0;
      await request(server)
        .get('/members/admin')
        .set('Authorization', auth(memberToken))
        .expect(403);
      await request(server)
        .patch(`/members/admin/${memberId}`)
        .set('Authorization', auth(memberToken))
        .send({ firstName: 'Other' })
        .expect(403);
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ isSuspended: true })
        .expect(400);
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ dateOfBirth: '2023-02-29' })
        .expect(400);
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ dateOfBirth: '9999-01-01' })
        .expect(400);
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ ageBand: 'AGE_55_PLUS' })
        .expect(400);
      await prisma.member.update({
        where: { id: memberId },
        data: { phone: '123' },
      });
      const legacy = await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ ageVisible: true })
        .expect(200);
      expect(legacy.body.data.phone).toBe('123');
      for (const [path, token] of [
        ['/members/me', memberToken],
        [`/members/admin/${memberId}`, adminToken],
      ]) {
        const invalid = await request(server)
          .patch(path)
          .set('Authorization', auth(token))
          .send({ phone: '123' })
          .expect(400);
        expect(invalid.body.error).toMatchObject({
          message: 'Validation failed',
          errors: { phone: ['phone must be a valid phone number'] },
        });
      }
      const international = await request(server)
        .patch(`/members/admin/${memberId}`)
        .set('Authorization', auth(adminToken))
        .send({ phone: '+1 (202) 555-0123' })
        .expect(200);
      expect(international.body.data.phone).toBe('+12025550123');
      const clearedPhone = await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ phone: null })
        .expect(200);
      expect(clearedPhone.body.data.phone).toBeNull();
      await request(server)
        .patch('/members/me')
        .set('Authorization', auth(memberToken))
        .send({ ageVisible: true, phone: '07911 123456' })
        .expect(200);
      const adminList = await request(server)
        .get(`/members/admin?status=ACTIVE&search=${firstName}%20Example`)
        .set('Authorization', auth(adminToken))
        .expect(200);
      expect(adminList.body.data.data[0]).toMatchObject({
        id: memberId,
        ageBand: 'AGE_25_34',
        status: 'ACTIVE',
        lastLogin: null,
        phone: '+447911123456',
      });
      expect(adminList.body.data.data[0]).not.toHaveProperty('dateOfBirth');
      const visibleSummary = await request(server)
        .get('/members/admin/overview')
        .set('Authorization', auth(adminToken))
        .expect(200);
      expect(
        visibleSummary.body.data.ageBands.find(
          (band: { ageBand: string }) => band.ageBand === 'AGE_25_34',
        )._count._all,
      ).toBe(initialCount + 1);
      await request(server)
        .patch(`/members/admin/${memberId}`)
        .set('Authorization', auth(adminToken))
        .send({ ageVisible: false })
        .expect(400);
      await request(server)
        .patch(`/members/admin/${memberId}`)
        .set('Authorization', auth(adminToken))
        .send({ dateOfBirth: '1990-01-01' })
        .expect(400);
      await request(server)
        .patch(`/members/admin/${memberId}/suspension`)
        .set('Authorization', auth(adminToken))
        .send({ isSuspended: true })
        .expect(200);
      await request(server)
        .get('/members/me')
        .set('Authorization', auth(memberToken))
        .expect(401);
      const suspended = await request(server)
        .get('/members/admin?status=SUSPENDED')
        .set('Authorization', auth(adminToken))
        .expect(200);
      expect(suspended.body.data.data).toEqual([
        expect.objectContaining({ id: memberId }),
      ]);
      await request(server)
        .post('/auth/login')
        .send({ email: memberEmail, password })
        .expect(401);
      await request(server)
        .patch(`/members/admin/${memberId}/suspension`)
        .set('Authorization', auth(adminToken))
        .send({ isSuspended: false })
        .expect(200);
      await request(server)
        .get('/members/me')
        .set('Authorization', auth(memberToken))
        .expect(401);
    });

    it('records sign-in but does not update last login on refresh', async () => {
      const server = app.getHttpServer();
      const login = await request(server)
        .post('/auth/login')
        .send({ email: memberEmail, password })
        .expect(200);
      const before = await prisma.user.findUniqueOrThrow({
        where: { id: memberUserId },
        select: { lastLogin: true },
      });
      expect(before.lastLogin).toBeInstanceOf(Date);
      await request(server)
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${login.body.data.refreshToken}`)
        .expect(200);
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: memberUserId },
        select: { lastLogin: true },
      });
      expect(after.lastLogin).toEqual(before.lastLogin);
    });

    it('uses an admin permission profile rather than inherited role scopes', async () => {
      const profile = await prisma.permissionProfile.create({
        data: { name: `directory-test-${suffix}` },
      });
      try {
        await prisma.user.update({
          where: { id: adminUserId },
          data: { permissionProfileId: profile.id },
        });
        const server = app.getHttpServer();
        await request(server)
          .get('/members/admin')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(403);
        await prisma.permissionProfile.update({
          where: { id: profile.id },
          data: { scopes: { connect: { name: 'member:read' } } },
        });
        await request(server)
          .get('/members/admin')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);
        await request(server)
          .patch(`/members/admin/${memberId}/suspension`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ isSuspended: true })
          .expect(403);
      } finally {
        await prisma.user.update({
          where: { id: adminUserId },
          data: { permissionProfileId: null },
        });
        await prisma.permissionProfile.delete({ where: { id: profile.id } });
      }
    });
  },
);
