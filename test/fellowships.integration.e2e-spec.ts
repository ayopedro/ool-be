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
import { FellowshipsController } from '../src/fellowships/fellowships.controller';
import {
  CreateFellowshipDto,
  CreateFellowshipPostDto,
  FellowshipDirectoryQueryDto,
} from '../src/fellowships/fellowships.dto';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

for (const [method, types] of Object.entries({
  list: [FellowshipDirectoryQueryDto, Object],
  create: [CreateFellowshipDto, Object],
  update: [String, CreateFellowshipDto, Object],
  posts: [String, FellowshipDirectoryQueryDto],
  replies: [String, String, FellowshipDirectoryQueryDto],
  createPost: [String, CreateFellowshipPostDto, Object],
  reply: [String, String, CreateFellowshipPostDto, Object],
})) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    FellowshipsController.prototype,
    method,
  );
}

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'fellowship-test-access-secret';
const suffix = randomUUID();

describe.skipIf(!databaseUrl)('house fellowships with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  let leaderId: string;
  let applicantId: string;
  let outsiderId: string;
  let newMemberId: string;
  let newMemberUserId: string;
  let applicantMemberId: string;
  let leaderMemberId: string;
  let outsiderMemberId: string;
  let fellowshipId: string;
  let secondId: string;
  let unledId: string;
  let slug: string;
  const emails = ['leader', 'applicant', 'outsider', 'new-member'].map(
    (name) => `${name}-${suffix}@example.test`,
  );
  const roleName = `fellowship-test-${suffix}`;
  const bearer = (id: string) =>
    `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
  const body = {
    name: `Fellowship ${suffix}`,
    description: 'Our weekly gathering',
    area: 'North Shore',
    meetingDayOfWeek: 2,
    meetingStartTime: '18:30',
    timezone: 'Europe/London',
    meetingMode: 'HYBRID',
    onlineMeetingUrl: 'https://meet.example.com/room',
    venueName: 'Community centre',
    address: '12 Private Street',
  };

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
    const [role, adminRole, scope] = await Promise.all([
      prisma.role.create({ data: { name: roleName } }),
      prisma.role.upsert({
        where: { name: 'admin' },
        create: { name: 'admin' },
        update: {},
      }),
      prisma.scope.upsert({
        where: { name: 'fellowships:create' },
        create: { name: 'fellowships:create' },
        update: {},
      }),
    ]);
    const profile = await prisma.permissionProfile.create({
      data: {
        name: `fellowship-creator-${suffix}`,
        scopes: { connect: { id: scope.id } },
      },
    });
    const users = await Promise.all(
      emails.map((email, index) =>
        prisma.user.create({
          data: {
            email,
            roles: {
              connect: {
                id: index === 1 || index === 3 ? role.id : adminRole.id,
              },
            },
            permissionProfileId: index === 1 || index === 3 ? null : profile.id,
            emailVerified: true,
            member: { create: { firstName: `User${index}`, lastName: 'Test' } },
          },
          include: { member: true },
        }),
      ),
    );
    [leaderId, applicantId, outsiderId] = users.map((user) => user.id);
    applicantMemberId = users[1].member!.id;
    leaderMemberId = users[0].member!.id;
    outsiderMemberId = users[2].member!.id;
    newMemberUserId = users[3].id;
    newMemberId = users[3].member!.id;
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
      await prisma.fellowship.deleteMany({
        where: {
          id: { in: [fellowshipId, secondId, unledId].filter(Boolean) },
        },
      });
      await prisma.user.deleteMany({ where: { email: { in: emails } } });
      await prisma.permissionProfile.deleteMany({
        where: { name: `fellowship-creator-${suffix}` },
      });
      await prisma.role.deleteMany({ where: { name: roleName } });
      await prisma.$disconnect();
    }
    if (app) await app.close();
    vi.unstubAllEnvs();
  });

  it('enforces membership approval, isolation, public wall reads and address privacy', async () => {
    await request(app.getHttpServer())
      .post('/fellowships')
      .send({ ...body, leaderMemberId })
      .expect(401);
    await request(app.getHttpServer())
      .post('/fellowships')
      .set('Authorization', bearer(leaderId))
      .send({ ...body, meetingStartTime: '25:00' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/fellowships')
      .set('Authorization', bearer(leaderId))
      .send({ ...body, onlineMeetingUrl: null })
      .expect(400);
    await request(app.getHttpServer())
      .post('/fellowships')
      .set('Authorization', bearer(leaderId))
      .send({ ...body, meetingMode: 'IN_PERSON', onlineMeetingUrl: 'invalid' })
      .expect(400);
    const created = await request(app.getHttpServer())
      .post('/fellowships')
      .set('Authorization', bearer(leaderId))
      .send({ ...body, leaderMemberId })
      .expect(201);
    fellowshipId = created.body.data.id;
    slug = created.body.data.slug;
    expect(created.body.data.currentUserMembershipState).toBe('LEADER');
    expect(created.body.data.memberCount).toBe(1);
    expect(created.body.data.leader.id).toBe(leaderId);
    expect(created.body.data).not.toHaveProperty('address');

    const other = await request(app.getHttpServer())
      .post('/fellowships')
      .set('Authorization', bearer(outsiderId))
      .send({
        ...body,
        name: `Other ${suffix}`,
        area: 'South',
        meetingMode: 'IN_PERSON',
        onlineMeetingUrl: undefined,
        address: undefined,
        venueName: undefined,
        leaderMemberId: outsiderMemberId,
      })
      .expect(201);
    secondId = other.body.data.id;
    const emptyLocation = await request(app.getHttpServer())
      .get(`/fellowships/${secondId}/meeting-location`)
      .set('Authorization', bearer(leaderId))
      .expect(200);
    expect(emptyLocation.body.data).toEqual({ venueName: null, address: null });

    const directory = await request(app.getHttpServer())
      .get('/fellowships')
      .query({ area: 'north shore', limit: 1 })
      .expect(200);
    expect(directory.body.data.items).toHaveLength(1);
    expect(directory.body.data.items[0].id).toBe(fellowshipId);
    expect(JSON.stringify(directory.body)).not.toContain(body.address);
    const anonymous = await request(app.getHttpServer())
      .get(`/fellowships/${slug}`)
      .expect(200);
    expect(anonymous.body.data.currentUserMembershipState).toBeNull();
    // The meeting link and member count are for Oasis Connect, not visitors.
    expect(anonymous.body.data).toMatchObject({
      onlineMeetingUrl: null,
      memberCount: null,
    });
    expect(JSON.stringify(anonymous.body)).not.toContain(body.address);
    const firstPage = await request(app.getHttpServer())
      .get('/fellowships')
      .query({ limit: 1 })
      .expect(200);
    expect(firstPage.body.data.nextCursor).toBeTruthy();
    const secondPage = await request(app.getHttpServer())
      .get('/fellowships')
      .query({ limit: 1, cursor: firstPage.body.data.nextCursor })
      .expect(200);
    expect(secondPage.body.data.items[0].id).not.toBe(
      firstPage.body.data.items[0].id,
    );
    expect(secondPage.body.data.nextCursor).toBeNull();
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}`)
      .set('Authorization', 'Bearer invalid')
      .expect(401);
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/meeting-location`)
      .expect(401);
    const location = await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/meeting-location`)
      .set('Authorization', bearer(outsiderId))
      .expect(200);
    expect(location.body.data).toEqual({
      venueName: body.venueName,
      address: body.address,
    });

    await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(applicantId))
      .send({ content: 'Not yet' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/membership-requests`)
      .expect(401);
    for (let i = 0; i < 2; i++) {
      const pending = await request(app.getHttpServer())
        .post(`/fellowships/${fellowshipId}/membership-requests`)
        .set('Authorization', bearer(applicantId))
        .expect(201);
      expect(pending.body.data.status).toBe('PENDING');
    }
    const pendingDetail = await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}`)
      .set('Authorization', bearer(applicantId))
      .expect(200);
    expect(pendingDetail.body.data.currentUserMembershipState).toBe('PENDING');
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/membership-requests`)
      .set('Authorization', bearer(outsiderId))
      .expect(403);
    await request(app.getHttpServer())
      .post(
        `/fellowships/${fellowshipId}/membership-requests/${applicantMemberId}/approve`,
      )
      .set('Authorization', bearer(outsiderId))
      .expect(403);
    const requests = await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/membership-requests`)
      .set('Authorization', bearer(leaderId))
      .expect(200);
    expect(requests.body.data).toHaveLength(1);
    expect(requests.body.data[0].member.id).toBe(applicantMemberId);
    await request(app.getHttpServer())
      .delete(
        `/fellowships/${fellowshipId}/membership-requests/${applicantMemberId}`,
      )
      .set('Authorization', bearer(outsiderId))
      .expect(403);
    const rejected = await request(app.getHttpServer())
      .delete(
        `/fellowships/${fellowshipId}/membership-requests/${applicantMemberId}`,
      )
      .set('Authorization', bearer(leaderId))
      .expect(200);
    expect(rejected.body.data).toBeNull();
    await request(app.getHttpServer())
      .post(
        `/fellowships/${fellowshipId}/membership-requests/${applicantMemberId}/approve`,
      )
      .set('Authorization', bearer(leaderId))
      .expect(404);
    await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/membership-requests`)
      .set('Authorization', bearer(applicantId))
      .expect(201);
    await request(app.getHttpServer())
      .post(
        `/fellowships/${fellowshipId}/membership-requests/${applicantMemberId}/approve`,
      )
      .set('Authorization', bearer(leaderId))
      .expect(201);
    const member = await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/membership-requests`)
      .set('Authorization', bearer(applicantId))
      .expect(201);
    expect(member.body.data.status).toBe('MEMBER');
    const memberDetail = await request(app.getHttpServer())
      .get(`/fellowships/${slug}`)
      .set('Authorization', bearer(applicantId))
      .expect(200);
    expect(memberDetail.body.data.currentUserMembershipState).toBe('MEMBER');
    expect(memberDetail.body.data.memberCount).toBe(2);
    await request(app.getHttpServer())
      .post(`/fellowships/${secondId}/posts`)
      .set('Authorization', bearer(applicantId))
      .send({ content: 'Not a member here' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(applicantId))
      .send({ content: '   ' })
      .expect(400);
    const post = await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(applicantId))
      .send({ content: 'Hello' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/fellowships/${secondId}/posts/${post.body.data.id}/replies`)
      .set('Authorization', bearer(outsiderId))
      .send({ content: 'Wrong fellowship' })
      .expect(404);
    const reply = await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/posts/${post.body.data.id}/replies`)
      .set('Authorization', bearer(leaderId))
      .send({ content: 'Welcome' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/posts/${reply.body.data.id}/replies`)
      .set('Authorization', bearer(leaderId))
      .send({ content: 'Nested replies are not supported' })
      .expect(404);
    const anotherPost = await request(app.getHttpServer())
      .post(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(leaderId))
      .send({ content: 'Another post' })
      .expect(201);
    await prisma.fellowshipPost.update({
      where: { id: post.body.data.id },
      data: { createdAt: new Date('2026-01-01T00:00:00Z') },
    });
    await prisma.fellowshipPost.update({
      where: { id: anotherPost.body.data.id },
      data: { createdAt: new Date('2026-01-02T00:00:00Z') },
    });
    // Posts are for the fellowship's own members, not visitors or other members.
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts`)
      .expect(401);
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(outsiderId))
      .expect(403);
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts/${post.body.data.id}/replies`)
      .set('Authorization', bearer(outsiderId))
      .expect(403);
    const wall = await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(leaderId))
      .query({ limit: 1 })
      .expect(200);
    expect(wall.body.data.items[0].content).toBe('Another post');
    expect(wall.body.data.nextCursor).toBeTruthy();
    const pageTwo = await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(leaderId))
      .query({ limit: 1, cursor: wall.body.data.nextCursor })
      .expect(200);
    expect(pageTwo.body.data.items[0].content).toBe('Hello');
    expect(pageTwo.body.data.items[0].replies[0].content).toBe('Welcome');
    expect(pageTwo.body.data.nextCursor).toBeNull();
    const author = await prisma.member.findUniqueOrThrow({
      where: { userId: leaderId },
    });
    await prisma.fellowshipPost.createMany({
      data: Array.from({ length: 25 }, (_, index) => ({
        fellowshipId,
        parentId: post.body.data.id,
        authorId: author.id,
        content: `Reply ${index}`,
      })),
    });
    const preview = await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(leaderId))
      .query({ limit: 2 })
      .expect(200);
    const firstPost = preview.body.data.items[1];
    expect(firstPost.replies).toHaveLength(20);
    expect(firstPost.repliesNextCursor).toBeTruthy();
    const remaining = await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts/${post.body.data.id}/replies`)
      .set('Authorization', bearer(leaderId))
      .query({ cursor: firstPost.repliesNextCursor, limit: 50 })
      .expect(200);
    expect(remaining.body.data.items).toHaveLength(6);
    expect(remaining.body.data.nextCursor).toBeNull();
    expect(
      new Set(
        [...firstPost.replies, ...remaining.body.data.items].map(
          (item: { id: string }) => item.id,
        ),
      ).size,
    ).toBe(26);
    await request(app.getHttpServer())
      .get(`/fellowships/${secondId}/posts/${post.body.data.id}/replies`)
      .set('Authorization', bearer(leaderId))
      .expect(404);
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts/${post.body.data.id}/replies`)
      .set('Authorization', bearer(leaderId))
      .query({ limit: 51 })
      .expect(400);
    await request(app.getHttpServer())
      .get(`/fellowships/${fellowshipId}/posts`)
      .set('Authorization', bearer(leaderId))
      .query({ cursor: 'invalid' })
      .expect(400);
  });

  it('paginates newest wall posts and chronological replies across equal timestamps', async () => {
    const author = await prisma.member.findUniqueOrThrow({
      where: { userId: outsiderId },
    });
    const ids = Array.from({ length: 5 }, () => randomUUID()).sort();
    const tie = new Date('2026-02-02T00:00:00Z');
    await prisma.fellowshipPost.createMany({
      data: ids.map((id, index) => ({
        id,
        fellowshipId: secondId,
        authorId: author.id,
        content: `Post ${index}`,
        createdAt:
          index === 0
            ? new Date('2026-02-01T00:00:00Z')
            : index === 4
              ? new Date('2026-02-03T00:00:00Z')
              : tie,
      })),
    });
    const replyIds = Array.from({ length: 3 }, () => randomUUID()).sort();
    await prisma.fellowshipPost.createMany({
      data: replyIds.map((id, index) => ({
        id,
        fellowshipId: secondId,
        parentId: ids[4],
        authorId: author.id,
        content: 'Reply',
        createdAt: index === 2 ? new Date('2026-02-03T00:00:00Z') : tie,
      })),
    });

    const postIds: string[] = [];
    let cursor: string | null = null;
    do {
      const response: request.Response = await request(app.getHttpServer())
        .get(`/fellowships/${secondId}/posts`)
        .set('Authorization', bearer(leaderId))
        .query({ limit: 2, ...(cursor ? { cursor } : {}) })
        .expect(200);
      postIds.push(
        ...response.body.data.items.map((item: { id: string }) => item.id),
      );
      cursor = response.body.data.nextCursor;
    } while (cursor && postIds.length <= ids.length);
    expect(cursor).toBeNull();
    expect(postIds).toEqual([ids[4], ids[3], ids[2], ids[1], ids[0]]);

    const replies: string[] = [];
    cursor = null;
    do {
      const response: request.Response = await request(app.getHttpServer())
        .get(`/fellowships/${secondId}/posts/${ids[4]}/replies`)
        .query({ limit: 1, ...(cursor ? { cursor } : {}) })
        .expect(200);
      replies.push(
        ...response.body.data.items.map((item: { id: string }) => item.id),
      );
      cursor = response.body.data.nextCursor;
    } while (cursor && replies.length <= replyIds.length);
    expect(cursor).toBeNull();
    expect(replies).toEqual(replyIds);
  });

  it('creates without a leader and restricts editing to fellowship managers', async () => {
    const created = await request(app.getHttpServer())
      .post('/fellowships')
      .set('Authorization', bearer(leaderId))
      .send({ ...body, name: `Unled ${suffix}` })
      .expect(201);
    unledId = created.body.data.id;
    expect(created.body.data).toMatchObject({
      leader: null,
      leaderName: null,
      memberCount: 0,
      currentUserMembershipState: 'NONE',
    });
    const pending = await request(app.getHttpServer())
      .post(`/fellowships/${unledId}/membership-requests`)
      .set('Authorization', bearer(newMemberUserId))
      .expect(201);
    expect(pending.body.data.status).toBe('PENDING');

    await request(app.getHttpServer())
      .put(`/fellowships/${unledId}`)
      .set('Authorization', bearer(leaderId))
      .send({ ...body, leaderMemberId: applicantMemberId })
      .expect(403);
    await request(app.getHttpServer())
      .put(`/fellowships/${fellowshipId}`)
      .set('Authorization', bearer(leaderId))
      .send({ ...body, leaderMemberId })
      .expect(403);

    const scope = await prisma.scope.upsert({
      where: { name: 'fellowships:manage' },
      create: { name: 'fellowships:manage' },
      update: {},
    });
    const managerProfile = await prisma.permissionProfile.create({
      data: {
        name: `fellowship-manager-${suffix}`,
        scopes: { connect: { id: scope.id } },
      },
    });
    await prisma.user.update({
      where: { id: leaderId },
      data: { permissionProfileId: managerProfile.id },
    });
    try {
      await request(app.getHttpServer())
        .post(
          `/fellowships/${unledId}/membership-requests/${newMemberId}/approve`,
        )
        .set('Authorization', bearer(leaderId))
        .expect(201);
      await request(app.getHttpServer())
        .put(`/fellowships/${unledId}`)
        .set('Authorization', bearer(leaderId))
        .send({ ...body, leaderMemberId: randomUUID() })
        .expect(404);
      await request(app.getHttpServer())
        .put(`/fellowships/${unledId}`)
        .set('Authorization', bearer(leaderId))
        .send({ ...body, leaderMemberId: applicantMemberId })
        .expect(409);
      const saved = await request(app.getHttpServer())
        .put(`/fellowships/${unledId}`)
        .set('Authorization', bearer(leaderId))
        .send({
          ...body,
          name: `Updated ${suffix}`,
          meetingMode: 'IN_PERSON',
          onlineMeetingUrl: undefined,
          leaderMemberId,
        })
        .expect(200);
      expect(saved.body.data).toMatchObject({
        name: `Updated ${suffix}`,
        leader: { memberId: leaderMemberId },
        memberCount: 2,
        onlineMeetingUrl: null,
      });
      const cleared = await request(app.getHttpServer())
        .put(`/fellowships/${unledId}`)
        .set('Authorization', bearer(leaderId))
        .send({
          ...body,
          meetingMode: 'ONLINE',
          venueName: undefined,
          address: undefined,
          leaderMemberId: null,
        })
        .expect(200);
      expect(cleared.body.data).toMatchObject({
        leader: null,
        leaderName: null,
        memberCount: 2,
      });
      expect(
        await prisma.fellowship.findUniqueOrThrow({ where: { id: unledId } }),
      ).toMatchObject({ leaderMemberId: null, address: null, venueName: null });
      const audit = await prisma.auditEvent.findFirst({
        where: { action: 'fellowship_update', targetId: unledId },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit?.targetLabel).toBe(body.name);
    } finally {
      await prisma.user.update({
        where: { id: leaderId },
        data: { permissionProfileId: null },
      });
      await prisma.permissionProfile.delete({
        where: { id: managerProfile.id },
      });
    }
  });
});
