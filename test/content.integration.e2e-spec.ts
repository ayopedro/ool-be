import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configuration, type AppConfig } from '../src/config/configuration';
import { ContentController } from '../src/content/content.controller';
import {
  CreateAnnouncementDto,
  CreateEventRequestDto,
  UpdateAnnouncementDto,
  UpdateEventDto,
} from '../src/content/content.dto';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

for (const [method, types] of Object.entries({
  createEvent: [Object, CreateEventRequestDto],
  updateEvent: [Object, String, UpdateEventDto],
  createAnnouncement: [Object, CreateAnnouncementDto],
  updateAnnouncement: [Object, String, UpdateAnnouncementDto],
})) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    ContentController.prototype,
    method,
  );
}

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'content-test-secret';
const suffix = randomUUID();

describe.skipIf(!databaseUrl)(
  'events and announcements with PostgreSQL',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let adminId: string;
    let eventOnlyId: string;
    let memberId: string;
    let eventId: string;
    let eventOnlyCreatedId: string;
    let announcementId: string;
    let standaloneId: string;
    const email = (name: string) => `content-${name}-${suffix}@example.test`;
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
      vi.stubEnv('STORAGE_PROVIDER', '');
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      const [adminRole, eventScope, announcementScope, publishScope] =
        await Promise.all([
          prisma.role.upsert({
            where: { name: 'admin' },
            create: { name: 'admin' },
            update: {},
          }),
          prisma.scope.upsert({
            where: { name: 'events:write' },
            create: { name: 'events:write' },
            update: {},
          }),
          prisma.scope.upsert({
            where: { name: 'announcements:write' },
            create: { name: 'announcements:write' },
            update: {},
          }),
          prisma.scope.upsert({
            where: { name: 'content:publish' },
            create: { name: 'content:publish' },
            update: {},
          }),
        ]);
      const memberRole = await prisma.role.create({
        data: {
          name: `content-member-${suffix}`,
          scopes: { connect: { id: eventScope.id } },
        },
      });
      const full = await prisma.permissionProfile.create({
        data: {
          name: `full-${suffix}`,
          scopes: {
            connect: [
              { id: eventScope.id },
              { id: announcementScope.id },
              { id: publishScope.id },
            ],
          },
        },
      });
      const eventOnly = await prisma.permissionProfile.create({
        data: {
          name: `event-${suffix}`,
          scopes: { connect: [{ id: eventScope.id }] },
        },
      });
      const [admin, eventUser, member] = await Promise.all([
        prisma.user.create({
          data: {
            email: email('admin'),
            roles: { connect: { id: adminRole.id } },
            permissionProfiles: { connect: { id: full.id } },
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: email('event'),
            roles: { connect: { id: adminRole.id } },
            permissionProfiles: { connect: { id: eventOnly.id } },
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: email('member'),
            roles: { connect: { id: memberRole.id } },
            emailVerified: true,
          },
        }),
      ]);
      adminId = admin.id;
      eventOnlyId = eventUser.id;
      memberId = member.id;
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
        if (standaloneId)
          await prisma.announcement.deleteMany({ where: { id: standaloneId } });
        if (announcementId)
          await prisma.announcement.deleteMany({
            where: { id: announcementId },
          });
        if (eventId) await prisma.event.deleteMany({ where: { id: eventId } });
        if (eventOnlyCreatedId)
          await prisma.event.deleteMany({ where: { id: eventOnlyCreatedId } });
        await prisma.user.deleteMany({
          where: {
            email: { in: [email('admin'), email('event'), email('member')] },
          },
        });
        await prisma.permissionProfile.deleteMany({
          where: { name: { in: [`full-${suffix}`, `event-${suffix}`] } },
        });
        await prisma.role.deleteMany({
          where: { name: `content-member-${suffix}` },
        });
        await prisma.$disconnect();
      }
      if (app) await app.close();
      vi.unstubAllEnvs();
    });

    it('creates a protected draft atomically and publishes only after review', async () => {
      const input = {
        title: 'Gathering',
        description: 'Meet together',
        date: '2027-01-02',
        times: '10am',
        location: 'Hall',
        imageUrl: 'https://example.test/event.jpg',
        imageAlt: 'People worshipping',
        createAnnouncement: true,
      };
      const server = app.getHttpServer();
      await request(server).post('/events').send(input).expect(401);
      await request(server)
        .post('/events')
        .set('Authorization', bearer(memberId))
        .send(input)
        .expect(403);
      await request(server)
        .post('/events')
        .set('Authorization', bearer(eventOnlyId))
        .send(input)
        .expect(403);
      expect(await prisma.event.count({ where: { title: input.title } })).toBe(
        0,
      );
      await request(server)
        .post('/events')
        .set('Authorization', bearer(adminId))
        .send({ ...input, date: '2027-02-30' })
        .expect(400);
      for (const startsAt of [
        '2027-01-02T10:00:00',
        '2027-02-30T10:00:00Z',
        '2027-01-02T10:00:00+14:30',
      ]) {
        await request(server)
          .post('/events')
          .set('Authorization', bearer(adminId))
          .send({ ...input, startsAt })
          .expect(400);
      }
      for (const timing of [
        { startsAt: '2027-01-02T10:00:00+01:00' },
        { startsAt: '2027-01-02T10:00:00+01:00', startTimezone: 'Not/A_Zone' },
        {
          startsAt: '2027-01-02T10:00:00+02:00',
          startTimezone: 'Europe/Paris',
        },
        {
          startsAt: '2027-01-03T10:00:00+01:00',
          startTimezone: 'Europe/Paris',
        },
      ]) {
        await request(server)
          .post('/events')
          .set('Authorization', bearer(adminId))
          .send({ ...input, ...timing })
          .expect(400);
      }
      await request(server)
        .post('/events')
        .set('Authorization', bearer(adminId))
        .send({
          ...input,
          date: '2027-03-28',
          startsAt: '2027-03-28T01:30:00+00:00',
          startTimezone: 'Europe/London',
        })
        .expect(400);

      const eventOnly = await request(server)
        .post('/events')
        .set('Authorization', bearer(eventOnlyId))
        .send({ ...input, createAnnouncement: false })
        .expect(201);
      eventOnlyCreatedId = eventOnly.body.data.event.id;
      expect(eventOnly.body.data.announcement).toBeNull();
      const standalone = await request(server)
        .post('/announcements')
        .set('Authorization', bearer(adminId))
        .send({ title: 'Standalone', body: '', time: '23:59' })
        .expect(201);
      standaloneId = standalone.body.data.id;
      expect(standalone.body.data).toMatchObject({
        status: 'DRAFT',
        eventId: null,
        publishedAt: null,
        time: '23:59',
      });
      for (const time of ['24:00', '12:60', '9:30', '09:30Z']) {
        await request(server)
          .patch(`/announcements/${standaloneId}`)
          .set('Authorization', bearer(adminId))
          .send({ time })
          .expect(400);
      }
      const timed = await request(server)
        .patch(`/announcements/${standaloneId}`)
        .set('Authorization', bearer(adminId))
        .send({ time: '09:30' })
        .expect(200);
      expect(timed.body.data.time).toBe('09:30');
      const preserved = await request(server)
        .patch(`/announcements/${standaloneId}`)
        .set('Authorization', bearer(adminId))
        .send({ body: 'Updated' })
        .expect(200);
      expect(preserved.body.data.time).toBe('09:30');
      const clearedTime = await request(server)
        .patch(`/announcements/${standaloneId}`)
        .set('Authorization', bearer(adminId))
        .send({ time: null })
        .expect(200);
      expect(clearedTime.body.data.time).toBeNull();

      const created = await request(server)
        .post('/events')
        .set('Authorization', bearer(adminId))
        .send({
          ...input,
          startsAt: '2027-01-02T10:00:00+01:00',
          startTimezone: 'Europe/Paris',
        })
        .expect(201);
      eventId = created.body.data.event.id;
      expect(created.body.data.event.startsAt).toBe('2027-01-02T09:00:00.000Z');
      expect(created.body.data.event.startTimezone).toBe('Europe/Paris');
      await request(server)
        .patch(`/events/${eventId}`)
        .set('Authorization', bearer(adminId))
        .send({ date: '2027-01-03' })
        .expect(400);
      await request(server)
        .patch(`/events/${eventId}`)
        .set('Authorization', bearer(adminId))
        .send({ startsAt: null })
        .expect(400);
      const edited = await request(server)
        .patch(`/events/${eventId}`)
        .set('Authorization', bearer(adminId))
        .send({ location: 'Updated hall' })
        .expect(200);
      expect(edited.body.data).toMatchObject({
        startsAt: '2027-01-02T09:00:00.000Z',
        startTimezone: 'Europe/Paris',
      });
      const cleared = await request(server)
        .patch(`/events/${eventId}`)
        .set('Authorization', bearer(adminId))
        .send({ startsAt: null, startTimezone: null })
        .expect(200);
      expect(cleared.body.data).toMatchObject({
        startsAt: null,
        startTimezone: null,
      });
      const draft = created.body.data.announcement;
      announcementId = draft.id;
      expect(draft).toMatchObject({
        title: input.title,
        body: input.description,
        date: input.date,
        time: null,
        location: input.location,
        eventId,
        status: 'DRAFT',
        imageUrl: input.imageUrl,
        imageAlt: input.imageAlt,
        publishedAt: null,
      });
      expect(
        (await request(server).get('/events').expect(200)).body.data,
      ).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: eventId })]),
      );
      await request(server).get(`/events/${eventId}`).expect(200);
      expect(
        (await request(server).get('/announcements').expect(200)).body.data,
      ).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: announcementId }),
        ]),
      );
      await request(server).get('/announcements/drafts').expect(401);
      await request(server)
        .get('/announcements/drafts')
        .set('Authorization', bearer(eventOnlyId))
        .expect(403);
      expect(
        (
          await request(server)
            .get('/announcements/drafts')
            .set('Authorization', bearer(adminId))
            .expect(200)
        ).body.data,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: announcementId }),
        ]),
      );
      await request(server)
        .patch(`/announcements/${announcementId}`)
        .set('Authorization', bearer(adminId))
        .send({
          imageUrl: 'https://example.test/image.png',
          body: 'Reviewed',
          time: '10:00',
        })
        .expect(200);
      await request(server)
        .patch(`/announcements/${announcementId}`)
        .set('Authorization', bearer(adminId))
        .send({ imageUrl: null })
        .expect(200);
      await request(server)
        .patch(`/announcements/${announcementId}`)
        .set('Authorization', bearer(adminId))
        .send({ title: null })
        .expect(400);
      const beforePublish = Date.now();
      const published = await request(server)
        .post(`/announcements/${announcementId}/publish`)
        .set('Authorization', bearer(adminId))
        .expect(201);
      const publishedAt = Date.parse(published.body.data.publishedAt);
      expect(publishedAt).toBeGreaterThanOrEqual(beforePublish);
      expect(publishedAt).toBeLessThanOrEqual(Date.now());
      expect(published.body.data.createdAt).toBe(draft.createdAt);
      expect(
        (await request(server).get('/announcements').expect(200)).body.data,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: announcementId,
            body: 'Reviewed',
            time: '10:00',
            imageUrl: null,
            status: 'PUBLISHED',
            publishedAt: published.body.data.publishedAt,
          }),
        ]),
      );
      await request(server)
        .patch(`/announcements/${announcementId}`)
        .set('Authorization', bearer(adminId))
        .send({ body: 'Changed' })
        .expect(409);

      await request(server)
        .delete(`/announcements/${standaloneId}`)
        .expect(401);
      await request(server)
        .delete(`/announcements/${standaloneId}`)
        .set('Authorization', bearer(memberId))
        .expect(403);
      await request(server)
        .delete(`/announcements/${standaloneId}`)
        .set('Authorization', bearer(eventOnlyId))
        .expect(403);
      await request(server)
        .delete('/announcements/not-a-uuid')
        .set('Authorization', bearer(adminId))
        .expect(400);
      const deletedDraft = await request(server)
        .delete(`/announcements/${standaloneId}`)
        .set('Authorization', bearer(adminId))
        .expect(200);
      expect(deletedDraft.body.data).toBeNull();
      await request(server)
        .delete(`/announcements/${standaloneId}`)
        .set('Authorization', bearer(adminId))
        .expect(404);
      await prisma.notification.create({
        data: {
          userId: adminId,
          type: 'ANNOUNCEMENT',
          title: 'News',
          body: 'News',
          targetKind: 'ANNOUNCEMENT',
          targetId: announcementId,
        },
      });
      await request(server)
        .delete(`/announcements/${announcementId}`)
        .set('Authorization', bearer(adminId))
        .expect(200);
      expect(
        await prisma.notification.count({
          where: { targetId: announcementId },
        }),
      ).toBe(0);
      expect(
        await prisma.event.findUnique({ where: { id: eventId } }),
      ).not.toBeNull();
      expect(
        (await request(server).get('/announcements').expect(200)).body.data,
      ).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: announcementId }),
        ]),
      );
    });

    it('validates uploaded content and refuses uploads without storage', async () => {
      const server = app.getHttpServer();
      const image = await sharp({
        create: { width: 1, height: 1, channels: 3, background: '#fff' },
      })
        .png()
        .toBuffer();
      await request(server)
        .post('/uploads/images')
        .attach('file', image, 'image.png')
        .expect(401);
      await request(server)
        .post('/uploads/images')
        .set('Authorization', bearer(adminId))
        .attach('file', Buffer.from('not an image'), {
          filename: 'image.png',
          contentType: 'image/png',
        })
        .expect(400);
      await request(server)
        .post('/uploads/images')
        .set('Authorization', bearer(adminId))
        .attach('file', image, 'image.png')
        .expect(503);
    });
  },
);
