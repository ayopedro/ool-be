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

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'test-access-secret';
const suffix = randomUUID();

describe.skipIf(!databaseUrl)('groups with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  let admin: string;
  let alice: string;
  let bob: string;
  let aliceMember: string;
  let groupId: string;
  let profileId: string;
  let profileUserId: string;
  const roleNames = [`groups-admin-${suffix}`, `groups-member-${suffix}`];
  const emails = ['admin', 'alice', 'bob'].map(
    (name) => `${name}-${suffix}@example.test`,
  );
  const bearer = (id: string) =>
    `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('JWT_ACCESS_SECRET', secret);
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    prisma = new PrismaService(
      new ConfigService<AppConfig, true>(configuration()),
    );
    const adminRole = await prisma.role.create({
      data: {
        name: roleNames[0],
        scopes: {
          connectOrCreate: [
            'groups:write',
            'groups:members:read',
            'groups:members:write',
          ].map((name) => ({ where: { name }, create: { name } })),
        },
      },
    });
    const memberRole = await prisma.role.create({
      data: { name: roleNames[1] },
    });
    const adminUser = await prisma.user.create({
      data: {
        email: emails[0],
        roles: { connect: { id: adminRole.id } },
        emailVerified: true,
      },
    });
    const aliceUser = await prisma.user.create({
      data: {
        email: emails[1],
        roles: { connect: { id: memberRole.id } },
        emailVerified: true,
        member: { create: { firstName: 'Alice', lastName: 'Member' } },
      },
      include: { member: true },
    });
    const bobUser = await prisma.user.create({
      data: {
        email: emails[2],
        roles: { connect: { id: memberRole.id } },
        emailVerified: true,
        member: { create: { firstName: 'Bob', lastName: 'Member' } },
      },
    });
    admin = adminUser.id;
    alice = aliceUser.id;
    bob = bobUser.id;
    aliceMember = aliceUser.member!.id;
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
    if (prisma) {
      if (groupId) await prisma.group.deleteMany({ where: { id: groupId } });
      await prisma.user.deleteMany({ where: { email: { in: emails } } });
      if (profileUserId)
        await prisma.user.delete({ where: { id: profileUserId } });
      if (profileId)
        await prisma.permissionProfile.delete({ where: { id: profileId } });
      await prisma.role.deleteMany({ where: { name: { in: roleNames } } });
      await prisma.$disconnect();
    }
    if (app) await app.close();
    vi.unstubAllEnvs();
  });

  it('enforces public access, scoped management, membership privacy and approvals', async () => {
    const group = {
      name: `Group ${suffix}`,
      tagline: 'Together',
      description: 'Community',
      leader: 'Leader',
      activities: 'Meet',
      access: 'closed',
    };
    await request(app.getHttpServer()).post('/groups').send(group).expect(401);
    await request(app.getHttpServer())
      .post('/groups')
      .set('Authorization', bearer(alice))
      .send(group)
      .expect(403);
    const created = await request(app.getHttpServer())
      .post('/groups')
      .set('Authorization', bearer(admin))
      .send(group)
      .expect(201);
    groupId = created.body.data.id;
    const slug = `group-${suffix}`;
    await prisma.group.update({ where: { id: groupId }, data: { slug } });
    const bySlug = await request(app.getHttpServer())
      .get(`/groups/${slug}`)
      .expect(200);
    expect(bySlug.body.data.id).toBe(groupId);
    const systemAdmin = await prisma.role.upsert({
      where: { name: 'admin' },
      create: { name: 'admin' },
      update: {},
    });
    const profile = await prisma.permissionProfile.create({
      data: {
        name: `groups-viewer-${suffix}`,
        scopes: { connect: { name: 'groups:members:read' } },
      },
    });
    profileId = profile.id;
    const profileUser = await prisma.user.create({
      data: {
        email: `groups-profile-${suffix}@example.test`,
        roles: { connect: { id: systemAdmin.id } },
        permissionProfileId: profileId,
        emailVerified: true,
      },
    });
    profileUserId = profileUser.id;
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .set('Authorization', bearer(profileUserId))
      .expect(200);
    await prisma.permissionProfile.update({
      where: { id: profileId },
      data: { scopes: { set: [] } },
    });
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .set('Authorization', bearer(profileUserId))
      .expect(403);
    const list = await request(app.getHttpServer()).get('/groups').expect(200);
    expect(
      list.body.data.some((item: { id: string }) => item.id === groupId),
    ).toBe(true);
    await request(app.getHttpServer()).get(`/groups/${groupId}`).expect(200);
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .expect(401);
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .set('Authorization', bearer(alice))
      .expect(403);
    const pending = await request(app.getHttpServer())
      .post(`/groups/${groupId}/join`)
      .set('Authorization', bearer(alice))
      .expect(201);
    expect(pending.body.data.status).toBe('pending');
    const myRequests = await request(app.getHttpServer())
      .get('/groups/my-requests')
      .set('Authorization', bearer(alice))
      .expect(200);
    expect(
      myRequests.body.data.map(
        (item: { group: { id: string } }) => item.group.id,
      ),
    ).toContain(groupId);
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .set('Authorization', bearer(alice))
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/groups/${groupId}`)
      .set('Authorization', bearer(admin))
      .send({ access: 'information-only' })
      .expect(409);
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/requests`)
      .set('Authorization', bearer(bob))
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/groups/${groupId}`)
      .set('Authorization', bearer(admin))
      .send({ access: 'open' })
      .expect(409);
    await request(app.getHttpServer())
      .delete(`/groups/${groupId}/requests/${aliceMember}`)
      .set('Authorization', bearer(admin))
      .expect(200);
    await request(app.getHttpServer())
      .post(`/groups/${groupId}/requests/${aliceMember}/approve`)
      .set('Authorization', bearer(admin))
      .expect(404);
    await request(app.getHttpServer())
      .post(`/groups/${groupId}/join`)
      .set('Authorization', bearer(alice))
      .expect(201);
    await request(app.getHttpServer())
      .post(`/groups/${groupId}/requests/${aliceMember}/approve`)
      .set('Authorization', bearer(admin))
      .expect(201);
    const resolved = await request(app.getHttpServer())
      .get('/groups/my-requests')
      .set('Authorization', bearer(alice))
      .expect(200);
    expect(resolved.body.data).toEqual([]);
    const members = await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .set('Authorization', bearer(alice))
      .expect(200);
    expect(members.body.data).toEqual([
      { member: { id: aliceMember, firstName: 'Alice', lastName: 'Member' } },
    ]);
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .set('Authorization', bearer(bob))
      .expect(403);
    await request(app.getHttpServer())
      .get(`/groups/${groupId}/members`)
      .set('Authorization', bearer(admin))
      .expect(200);
    const mine = await request(app.getHttpServer())
      .get('/groups/mine')
      .set('Authorization', bearer(alice))
      .expect(200);
    expect(mine.body.data.map((item: { id: string }) => item.id)).toContain(
      groupId,
    );
    await request(app.getHttpServer())
      .delete(`/groups/${groupId}/join`)
      .set('Authorization', bearer(alice))
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/groups/${groupId}`)
      .set('Authorization', bearer(admin))
      .send({ access: 'information-only' })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/groups/${groupId}/join`)
      .set('Authorization', bearer(alice))
      .expect(409);
    await request(app.getHttpServer())
      .put(`/groups/${groupId}/members/${aliceMember}`)
      .set('Authorization', bearer(admin))
      .expect(409);
    await request(app.getHttpServer())
      .patch(`/groups/${groupId}`)
      .set('Authorization', bearer(admin))
      .send({ access: 'open' })
      .expect(200);
    const joined = await request(app.getHttpServer())
      .post(`/groups/${groupId}/join`)
      .set('Authorization', bearer(alice))
      .expect(201);
    expect(joined.body.data.status).toBe('member');
    await request(app.getHttpServer())
      .post(`/groups/${groupId}/join`)
      .set('Authorization', bearer(alice))
      .expect(409);
    await request(app.getHttpServer())
      .patch(`/groups/${groupId}`)
      .set('Authorization', bearer(admin))
      .send({ name: null })
      .expect(400);
    await request(app.getHttpServer())
      .delete(`/groups/${groupId}`)
      .set('Authorization', bearer(admin))
      .expect(200);
    await request(app.getHttpServer()).get(`/groups/${groupId}`).expect(404);
    await request(app.getHttpServer()).get(`/groups/${slug}`).expect(404);
    await request(app.getHttpServer())
      .post(`/groups/${groupId}/join`)
      .set('Authorization', bearer(bob))
      .expect(404);
  });

  it('does not infer a join policy when access is unspecified', async () => {
    const group = await prisma.group.create({
      data: {
        slug: `unspecified-${suffix}`,
        name: 'Unspecified',
        tagline: 'Together',
        description: 'Community',
        leader: '',
        activities: '',
        access: '',
      },
    });
    try {
      await request(app.getHttpServer())
        .post(`/groups/${group.id}/join`)
        .set('Authorization', bearer(alice))
        .expect(409);
      expect(
        await prisma.groupJoinRequest.count({ where: { groupId: group.id } }),
      ).toBe(0);
    } finally {
      await prisma.group.delete({ where: { id: group.id } });
    }
  });
});
