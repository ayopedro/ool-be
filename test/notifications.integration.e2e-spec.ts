import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { configuration, type AppConfig } from '../src/config/configuration';
import { ContentService } from '../src/content/content.service';
import { PrismaService } from '../src/database/prisma.service';
import { FellowshipsService } from '../src/fellowships/fellowships.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { NotificationsController } from '../src/notifications/notifications.controller';
import {
  NotificationMuteDto,
  NotificationsQueryDto,
} from '../src/notifications/notifications.dto';
import { NotificationsService } from '../src/notifications/notifications.service';

for (const [method, types] of Object.entries({
  list: [Object, NotificationsQueryDto],
  setTypeMute: [Object, String, NotificationMuteDto],
  setFellowshipMute: [Object, String, NotificationMuteDto],
})) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    NotificationsController.prototype,
    method,
  );
}

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'notifications-test-access-secret';
const suffix = randomUUID();

describe.skipIf(!databaseUrl)('in-app notifications with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  let fellowships: FellowshipsService;
  let content: ContentService;
  let notifications: NotificationsService;
  let users: { id: string; member: { id: string } | null }[];
  let fellowshipId: string;
  let roleId: string;
  const bearer = (id: string) =>
    `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
  const emails = ['leader', 'member', 'pending'].map(
    (name) => `${name}-${suffix}@example.test`,
  );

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
    const role = await prisma.role.create({
      data: { name: `notifications-${suffix}` },
    });
    roleId = role.id;
    users = await Promise.all(
      emails.map((email) =>
        prisma.user.create({
          data: {
            email,
            roles: { connect: { id: roleId } },
            emailVerified: true,
            member: { create: { firstName: 'Test', lastName: 'Member' } },
          },
          include: { member: true },
        }),
      ),
    );
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    await app.init();
    fellowships = app.get(FellowshipsService);
    content = app.get(ContentService);
    notifications = app.get(NotificationsService);
    const fellowship = await fellowships.create(
      {
        name: `Group ${suffix}`,
        description: 'Test',
        area: 'Test',
        meetingDayOfWeek: 1,
        meetingStartTime: '18:00',
        timezone: 'UTC',
        meetingMode: 'IN_PERSON',
      },
      users[0].id,
    );
    fellowshipId = fellowship.id;
    await fellowships.requestMembership(fellowshipId, users[1].id);
    await fellowships.approve(fellowshipId, users[1].member!.id, users[0].id);
    await fellowships.requestMembership(fellowshipId, users[2].id);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.fellowship.deleteMany({ where: { id: fellowshipId } });
      await prisma.announcement.deleteMany({
        where: { title: `Announcement ${suffix}` },
      });
      await prisma.event.deleteMany({
        where: { title: { startsWith: `Event ${suffix}` } },
      });
      await prisma.user.deleteMany({ where: { email: { in: emails } } });
      await prisma.role.deleteMany({ where: { id: roleId } });
      await prisma.$disconnect();
    }
    if (app) await app.close();
    vi.unstubAllEnvs();
  });

  it('notifies once on publication and once per due event despite concurrent workers', async () => {
    const announcement = await content.createAnnouncement({
      title: `Announcement ${suffix}`,
      body: 'Announcement body',
    });
    expect(
      await prisma.notification.count({ where: { targetId: announcement.id } }),
    ).toBe(0);
    await notifications.setTypeMute(users[1].id, 'ANNOUNCEMENT', true);
    vi.spyOn(notifications, 'announcementPublished').mockRejectedValueOnce(
      new Error('Delivery failed'),
    );
    await expect(content.publish(announcement.id)).rejects.toThrow(
      'Delivery failed',
    );
    expect(
      (
        await prisma.announcement.findUniqueOrThrow({
          where: { id: announcement.id },
        })
      ).status,
    ).toBe('DRAFT');
    await content.publish(announcement.id);
    expect(
      await prisma.notification.count({ where: { targetId: announcement.id } }),
    ).toBe(2);
    expect(
      await prisma.notification.count({
        where: { targetId: announcement.id, userId: users[1].id },
      }),
    ).toBe(0);
    await expect(content.publish(announcement.id)).rejects.toThrow();
    expect(
      await prisma.notification.count({ where: { targetId: announcement.id } }),
    ).toBe(2);

    await notifications.setTypeMute(users[1].id, 'EVENT_REMINDER', true);
    const event = await prisma.event.create({
      data: {
        title: `Event ${suffix}`,
        date: '2030-01-01',
        times: '18:00',
        startsAt: new Date(Date.now() + 60 * 60 * 1000),
        startTimezone: 'UTC',
      },
    });
    const noStart = await prisma.event.create({
      data: {
        title: `Event ${suffix} no start`,
        date: '2030-01-01',
        times: 'TBA',
      },
    });
    const later = await prisma.event.create({
      data: {
        title: `Event ${suffix} later`,
        date: '2030-01-01',
        times: '18:00',
        startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        startTimezone: 'UTC',
      },
    });
    await notifications.sendEventReminder(noStart.id);
    await notifications.sendEventReminder(later.id);
    expect(
      await prisma.eventReminder.count({
        where: { eventId: { in: [noStart.id, later.id] } },
      }),
    ).toBe(0);
    await Promise.all([
      notifications.sendDueEventReminders(),
      notifications.sendDueEventReminders(),
    ]);
    expect(
      await prisma.eventReminder.count({ where: { eventId: event.id } }),
    ).toBe(1);
    expect(
      await prisma.notification.count({
        where: { targetId: event.id, type: 'EVENT_REMINDER' },
      }),
    ).toBe(2);
    expect(
      await prisma.notification.count({
        where: { targetId: event.id, userId: users[1].id },
      }),
    ).toBe(0);
    await notifications.setTypeMute(users[1].id, 'EVENT_REMINDER', false);
    await notifications.sendEventReminder(event.id);
    expect(
      await prisma.notification.count({
        where: { targetId: event.id, type: 'EVENT_REMINDER' },
      }),
    ).toBe(2);
    await prisma.notification.deleteMany({
      where: { targetId: { in: [announcement.id, event.id] } },
    });
  });

  it('refreshes reminders when an event start changes, but not for other edits', async () => {
    const first = new Date(Date.now() + 60 * 60 * 1000);
    const next = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const event = await prisma.event.create({
      data: {
        title: `Event ${suffix} rescheduled`,
        date: first.toISOString().slice(0, 10),
        times: 'TBA',
        startsAt: first,
        startTimezone: 'UTC',
      },
    });
    try {
      await notifications.sendEventReminder(event.id);
      const original = await prisma.notification.findFirstOrThrow({
        where: { userId: users[0].id, targetId: event.id },
      });
      await notifications.markRead(users[0].id, original.id);
      await content.updateEvent(event.id, { title: event.title });
      await notifications.sendEventReminder(event.id);
      expect(
        (
          await prisma.notification.findUniqueOrThrow({
            where: { id: original.id },
          })
        ).readAt,
      ).not.toBeNull();
      await content.updateEvent(event.id, {
        date: next.toISOString().slice(0, 10),
        startsAt: next.toISOString(),
        startTimezone: 'UTC',
      });
      await Promise.all([
        notifications.sendEventReminder(event.id),
        notifications.sendEventReminder(event.id),
      ]);
      const refreshed = await prisma.notification.findUniqueOrThrow({
        where: { id: original.id },
      });
      expect(refreshed.readAt).toBeNull();
      expect(refreshed.createdAt.getTime()).toBeGreaterThanOrEqual(
        original.createdAt.getTime(),
      );
      expect(
        await prisma.notification.count({
          where: { userId: users[0].id, targetId: event.id },
        }),
      ).toBe(1);
      expect(
        await prisma.eventReminder.count({ where: { eventId: event.id } }),
      ).toBe(1);
      await content.updateEvent(event.id, {
        startsAt: null,
        startTimezone: null,
      });
      expect(
        await prisma.eventReminder.count({ where: { eventId: event.id } }),
      ).toBe(0);
      await notifications.sendEventReminder(event.id);
      const later = new Date(Date.now() + 48 * 60 * 60 * 1000);
      await content.updateEvent(event.id, {
        date: later.toISOString().slice(0, 10),
        startsAt: later.toISOString(),
        startTimezone: 'UTC',
      });
      await notifications.sendEventReminder(event.id);
      expect(
        await prisma.eventReminder.count({ where: { eventId: event.id } }),
      ).toBe(0);
    } finally {
      await prisma.notification.deleteMany({ where: { targetId: event.id } });
      await prisma.event.delete({ where: { id: event.id } });
    }
  });

  it('delivers only to approved members, validates and applies mutes, and enforces ownership', async () => {
    await request(app.getHttpServer()).get('/notifications').expect(401);
    await request(app.getHttpServer())
      .put('/notifications/preferences/types/FELLOWSHIP_POST')
      .set('Authorization', bearer(users[1].id))
      .send({ muted: 'true' })
      .expect(400);
    await request(app.getHttpServer())
      .put(`/notifications/preferences/fellowships/${fellowshipId}`)
      .set('Authorization', bearer(users[2].id))
      .send({ muted: true })
      .expect(403);

    const post = await fellowships.createPost(
      fellowshipId,
      { content: 'Private content' },
      users[0].id,
    );
    const response = await request(app.getHttpServer())
      .get('/notifications')
      .set('Authorization', bearer(users[1].id))
      .expect(200);
    expect(response.body.data.items).toMatchObject([
      {
        type: 'FELLOWSHIP_POST',
        readAt: null,
        target: { kind: 'FELLOWSHIP_POST', id: post.id, fellowshipId },
      },
    ]);
    expect(JSON.stringify(response.body)).not.toContain('Private content');
    const id = response.body.data.items[0].id;
    expect(
      (
        await request(app.getHttpServer())
          .get('/notifications')
          .set('Authorization', bearer(users[2].id))
          .expect(200)
      ).body.data.items,
    ).toEqual([]);
    await request(app.getHttpServer())
      .patch(`/notifications/${id}/read`)
      .set('Authorization', bearer(users[2].id))
      .expect(404);
    const read = await request(app.getHttpServer())
      .patch(`/notifications/${id}/read`)
      .set('Authorization', bearer(users[1].id))
      .expect(200);
    expect(read.body.data.readAt).toBeTruthy();

    await request(app.getHttpServer())
      .put('/notifications/preferences/types/FELLOWSHIP_REPLY')
      .set('Authorization', bearer(users[1].id))
      .send({ muted: true })
      .expect(200);
    await fellowships.reply(
      fellowshipId,
      post.id,
      { content: 'Muted reply' },
      users[0].id,
    );
    await fellowships.createPost(
      fellowshipId,
      { content: 'Another post' },
      users[0].id,
    );
    const first = await request(app.getHttpServer())
      .get('/notifications?limit=1')
      .set('Authorization', bearer(users[1].id))
      .expect(200);
    expect(first.body.data.items).toHaveLength(1);
    expect(first.body.data.nextCursor).toBeTruthy();
    const second = await request(app.getHttpServer())
      .get('/notifications')
      .query({ limit: 1, cursor: first.body.data.nextCursor })
      .set('Authorization', bearer(users[1].id))
      .expect(200);
    expect(second.body.data.items[0].id).toBe(id);
    expect(second.body.data.nextCursor).toBeNull();

    await request(app.getHttpServer())
      .put(`/notifications/preferences/fellowships/${fellowshipId}`)
      .set('Authorization', bearer(users[1].id))
      .send({ muted: true })
      .expect(200);
    await fellowships.createPost(
      fellowshipId,
      { content: 'Muted group' },
      users[0].id,
    );
    expect(
      await prisma.notification.count({ where: { userId: users[1].id } }),
    ).toBe(2);
    await prisma.fellowshipMembership.delete({
      where: {
        fellowshipId_memberId: { fellowshipId, memberId: users[1].member!.id },
      },
    });
    expect(
      (
        await request(app.getHttpServer())
          .get('/notifications')
          .set('Authorization', bearer(users[1].id))
          .expect(200)
      ).body.data.items,
    ).toEqual([]);
    await request(app.getHttpServer())
      .patch(`/notifications/${id}/read`)
      .set('Authorization', bearer(users[1].id))
      .expect(404);
  });
});
