import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { AuthTokenStore } from '../src/auth/auth-token.store';

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'departments-test-secret';
const suffix = randomUUID();
const scopes = [
  'departments:view',
  'departments:create',
  'departments:edit',
  'departments:archive',
  'departments:manage-members',
];

describe.skipIf(!databaseUrl)('departments with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  let managerId: string;
  let memberId: string;
  let memberUserId: string;
  let outsiderId: string;
  let departmentId: string;
  let profileUserId: string;
  let profileId: string;
  let roleIds: string[];
  const token = (id: string) =>
    `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('JWT_ACCESS_SECRET', secret);
    vi.stubEnv('JWT_REFRESH_SECRET', 'refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    prisma = new PrismaService(
      new ConfigService<AppConfig, true>(configuration()),
    );
    for (const name of scopes) {
      await prisma.scope.upsert({
        where: { name },
        create: { name },
        update: {},
      });
    }
    const managerRole = await prisma.role.create({
      data: {
        name: `department-manager-${suffix}`,
        scopes: { connect: scopes.map((name) => ({ name })) },
      },
    });
    const memberRole = await prisma.role.create({
      data: { name: `department-member-${suffix}` },
    });
    roleIds = [managerRole.id, memberRole.id];
    const manager = await prisma.user.create({
      data: {
        email: `manager-${suffix}@example.test`,
        roleId: managerRole.id,
        emailVerified: true,
      },
    });
    const member = await prisma.user.create({
      data: {
        email: `member-${suffix}@example.test`,
        roleId: memberRole.id,
        emailVerified: true,
        member: { create: { firstName: 'Alex', lastName: 'Example' } },
      },
      include: { member: true },
    });
    const outsider = await prisma.user.create({
      data: {
        email: `outsider-${suffix}@example.test`,
        roleId: memberRole.id,
        emailVerified: true,
      },
    });
    managerId = manager.id;
    memberUserId = member.id;
    memberId = member.member!.id;
    outsiderId = outsider.id;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .overrideProvider(AuthTokenStore)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (prisma) {
      if (departmentId) {
        await prisma.department.update({
          where: { id: departmentId },
          data: { leaderMemberId: null },
        });
        await prisma.department.delete({ where: { id: departmentId } });
      }
      await prisma.user.deleteMany({
        where: {
          id: {
            in: [managerId, memberUserId, outsiderId, profileUserId].filter(
              Boolean,
            ),
          },
        },
      });
      if (profileId)
        await prisma.permissionProfile.delete({ where: { id: profileId } });
      await prisma.role.deleteMany({ where: { id: { in: roleIds ?? [] } } });
      await prisma.$disconnect();
    }
    if (app) await app.close();
    vi.unstubAllEnvs();
  });

  it('enforces membership visibility, scoped management, leader integrity and archival', async () => {
    const body = {
      slug: `choir-${suffix}`,
      name: 'Choir',
      tagline: 'Sing together',
      description: 'A serving team',
      leaderName: 'To be announced',
      activities: ['Singing'],
    };
    await request(app.getHttpServer()).get('/departments').expect(401);
    await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', token(outsiderId))
      .send(body)
      .expect(403);
    const created = await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', token(managerId))
      .send(body)
      .expect(201);
    departmentId = created.body.data.id;
    expect(created.body.data.isPublic).toBe(false);
    await request(app.getHttpServer())
      .get(`/departments/public/${body.slug}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/departments/${departmentId}`)
      .set('Authorization', token(outsiderId))
      .send({ isPublic: true })
      .expect(403);
    const adminRole = await prisma.role.upsert({
      where: { name: 'admin' },
      create: { name: 'admin' },
      update: {},
    });
    const profile = await prisma.permissionProfile.create({
      data: {
        name: `department-viewer-${suffix}`,
        scopes: { connect: { name: 'departments:view' } },
      },
    });
    profileId = profile.id;
    const profileUser = await prisma.user.create({
      data: {
        email: `profile-${suffix}@example.test`,
        roleId: adminRole.id,
        permissionProfileId: profile.id,
        emailVerified: true,
      },
    });
    profileUserId = profileUser.id;
    await request(app.getHttpServer())
      .get(`/departments/${departmentId}`)
      .set('Authorization', token(profileUserId))
      .expect(200);
    await prisma.permissionProfile.update({
      where: { id: profileId },
      data: { scopes: { set: [] } },
    });
    await request(app.getHttpServer())
      .get(`/departments/${departmentId}`)
      .set('Authorization', token(profileUserId))
      .expect(404);
    await request(app.getHttpServer())
      .post('/departments')
      .set('Authorization', token(managerId))
      .send(body)
      .expect(409);
    await request(app.getHttpServer())
      .get(`/departments/${departmentId}`)
      .set('Authorization', token(outsiderId))
      .expect(404);
    await request(app.getHttpServer())
      .get(`/departments/by-slug/${body.slug}`)
      .set('Authorization', token(outsiderId))
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/departments/${departmentId}`)
      .set('Authorization', token(managerId))
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/departments/${departmentId}`)
      .set('Authorization', token(managerId))
      .send({ name: null })
      .expect(400);
    const outsiderList = await request(app.getHttpServer())
      .get('/departments')
      .set('Authorization', token(outsiderId))
      .expect(200);
    expect(outsiderList.body.data).toEqual([]);
    await request(app.getHttpServer())
      .patch(`/departments/${departmentId}`)
      .set('Authorization', token(managerId))
      .send({ leaderMemberId: memberId })
      .expect(409);
    await request(app.getHttpServer())
      .put(`/departments/${departmentId}/members/${memberId}`)
      .set('Authorization', token(managerId))
      .expect(200);
    await request(app.getHttpServer())
      .put(`/departments/${departmentId}/members/${memberId}`)
      .set('Authorization', token(managerId))
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/departments/${departmentId}`)
      .set('Authorization', token(managerId))
      .send({ leaderMemberId: memberId })
      .expect(200);
    const visible = await request(app.getHttpServer())
      .get(`/departments/${departmentId}`)
      .set('Authorization', token(memberUserId))
      .expect(200);
    expect(visible.body.data.members).toEqual([
      { id: memberId, firstName: 'Alex', lastName: 'Example' },
    ]);
    expect(visible.body.data.leader).toBe('Alex Example');
    await request(app.getHttpServer())
      .patch(`/departments/${departmentId}`)
      .set('Authorization', token(managerId))
      .send({ isPublic: true, hue: '15' })
      .expect(200);
    const publicDepartment = await request(app.getHttpServer())
      .get(`/departments/public/${body.slug}`)
      .expect(200);
    expect(publicDepartment.body.data).toEqual({
      id: departmentId,
      ...body,
      hue: '15',
      image: null,
    });
    const publicList = await request(app.getHttpServer())
      .get('/departments/public')
      .expect(200);
    expect(publicList.body.data).toContainEqual(publicDepartment.body.data);
    await request(app.getHttpServer())
      .get(`/departments/by-slug/${body.slug}`)
      .set('Authorization', token(memberUserId))
      .expect(200);
    await request(app.getHttpServer())
      .put(`/departments/${departmentId}/archive`)
      .set('Authorization', token(memberUserId))
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/departments/${departmentId}/members/${memberId}`)
      .set('Authorization', token(managerId))
      .expect(409);
    await request(app.getHttpServer())
      .put(`/departments/${departmentId}/archive`)
      .set('Authorization', token(managerId))
      .expect(200);
    await request(app.getHttpServer())
      .get(`/departments/public/${body.slug}`)
      .expect(404);
    const publicAfterArchive = await request(app.getHttpServer())
      .get('/departments/public')
      .expect(200);
    expect(publicAfterArchive.body.data).not.toContainEqual(
      publicDepartment.body.data,
    );
    await request(app.getHttpServer())
      .get(`/departments/${departmentId}`)
      .set('Authorization', token(memberUserId))
      .expect(404);
    await request(app.getHttpServer())
      .get('/departments?archived=true')
      .set('Authorization', token(memberUserId))
      .expect(403);
    const archived = await request(app.getHttpServer())
      .get('/departments?archived=true')
      .set('Authorization', token(managerId))
      .expect(200);
    expect(
      archived.body.data.some(
        (item: { id: string }) => item.id === departmentId,
      ),
    ).toBe(true);
    await request(app.getHttpServer())
      .patch(`/departments/${departmentId}`)
      .set('Authorization', token(managerId))
      .send({ name: 'New name' })
      .expect(409);
    await request(app.getHttpServer())
      .put(`/departments/${departmentId}/members/${memberId}`)
      .set('Authorization', token(managerId))
      .expect(409);
    await request(app.getHttpServer())
      .put(`/departments/${departmentId}/restore`)
      .set('Authorization', token(managerId))
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/departments/${departmentId}`)
      .set('Authorization', token(managerId))
      .send({ leaderMemberId: null })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/departments/${departmentId}/members/${memberId}`)
      .set('Authorization', token(managerId))
      .expect(200);
    await request(app.getHttpServer())
      .get(`/departments/${departmentId}`)
      .set('Authorization', token(memberUserId))
      .expect(404);
  });
});
