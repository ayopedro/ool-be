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
import { ManualController } from '../src/fellowships/manual.controller';
import {
  CreateManualLessonDto,
  ManualLessonQueryDto,
  UpdateManualLessonDto,
} from '../src/fellowships/manual.dto';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

Reflect.defineMetadata(
  'design:paramtypes',
  [Object, CreateManualLessonDto],
  ManualController.prototype,
  'create',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [Object, String, UpdateManualLessonDto],
  ManualController.prototype,
  'update',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [ManualLessonQueryDto],
  ManualController.prototype,
  'list',
);

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'manual-test-secret';
const suffix = randomUUID();

describe.skipIf(!databaseUrl)(
  'shared fellowship manual with PostgreSQL',
  () => {
    let prisma: PrismaService;
    let app: INestApplication;
    let admin: string;
    let unprivilegedAdmin: string;
    let member: string;
    let roleId: string;
    let grantedProfileId: string;
    let emptyProfileId: string;
    const lessonIds: string[] = [];
    const emails = ['admin', 'no-scope', 'member'].map(
      (name) => `manual-${name}-${suffix}@example.test`,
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
      const scope = await prisma.scope.upsert({
        where: { name: 'manuals:manage' },
        create: { name: 'manuals:manage' },
        update: {},
      });
      const adminRole = await prisma.role.upsert({
        where: { name: 'admin' },
        create: { name: 'admin' },
        update: {},
      });
      const role = await prisma.role.create({
        data: {
          name: `manual-member-${suffix}`,
          scopes: { connect: { id: scope.id } },
        },
      });
      roleId = role.id;
      const grantedProfile = await prisma.permissionProfile.create({
        data: {
          name: `manual-granted-${suffix}`,
          scopes: { connect: { id: scope.id } },
        },
      });
      grantedProfileId = grantedProfile.id;
      const emptyProfile = await prisma.permissionProfile.create({
        data: { name: `manual-empty-${suffix}` },
      });
      emptyProfileId = emptyProfile.id;
      const [adminUser, unprivilegedUser, memberUser] = await Promise.all([
        prisma.user.create({
          data: {
            email: emails[0],
            roles: { connect: { id: adminRole.id } },
            permissionProfileId: grantedProfileId,
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: emails[1],
            roles: { connect: { id: adminRole.id } },
            permissionProfileId: emptyProfileId,
            emailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: emails[2],
            roles: { connect: { id: roleId } },
            emailVerified: true,
          },
        }),
      ]);
      admin = adminUser.id;
      unprivilegedAdmin = unprivilegedUser.id;
      member = memberUser.id;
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
        await prisma.manualLesson.deleteMany({
          where: { id: { in: lessonIds } },
        });
        await prisma.user.deleteMany({ where: { email: { in: emails } } });
        await prisma.permissionProfile.deleteMany({
          where: {
            id: { in: [grantedProfileId, emptyProfileId].filter(Boolean) },
          },
        });
        if (roleId) await prisma.role.deleteMany({ where: { id: roleId } });
        await prisma.$disconnect();
      }
      if (app) await app.close();
      vi.unstubAllEnvs();
    });

    it('lets everyone read ordered lessons but only scoped admins manage them', async () => {
      const body = {
        title: `Lesson ${suffix}`,
        content: 'Shared text',
        position: 2,
        startYear: 2025,
      };
      const url = '/fellowship-manual/lessons';
      await request(app.getHttpServer()).post(url).send(body).expect(401);
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer(unprivilegedAdmin))
        .send(body)
        .expect(403);
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer(member))
        .send(body)
        .expect(403);
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer(admin))
        .send({ ...body, content: '   ' })
        .expect(400);
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer(admin))
        .send({ ...body, position: -1 })
        .expect(400);
      const second = await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer(admin))
        .send(body)
        .expect(201);
      lessonIds.push(second.body.data.id);
      const first = await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer(admin))
        .send({
          title: `Earlier ${suffix}`,
          content: 'First',
          position: 1,
          startYear: 2025,
        })
        .expect(201);
      lessonIds.push(first.body.data.id);
      const newYear = await request(app.getHttpServer())
        .post(url)
        .set('Authorization', bearer(admin))
        .send({ ...body, startYear: 2026 })
        .expect(201);
      lessonIds.push(newYear.body.data.id);
      const years = await request(app.getHttpServer())
        .get('/fellowship-manual/years')
        .expect(200);
      expect(years.body.data).toEqual([
        { startYear: 2026, endYear: 2027, label: '2026/2027' },
        { startYear: 2025, endYear: 2026, label: '2025/2026' },
      ]);
      const publicList = await request(app.getHttpServer())
        .get(url)
        .expect(200);
      expect(
        publicList.body.data
          .filter((lesson: { id: string }) => lessonIds.includes(lesson.id))
          .map((lesson: { id: string }) => lesson.id),
      ).toEqual([
        newYear.body.data.id,
        first.body.data.id,
        second.body.data.id,
      ]);
      const yearList = await request(app.getHttpServer())
        .get(url)
        .query({ startYear: 2025 })
        .expect(200);
      expect(
        yearList.body.data.map((lesson: { id: string }) => lesson.id),
      ).toEqual([first.body.data.id, second.body.data.id]);
      await request(app.getHttpServer())
        .get(url)
        .query({ startYear: 10000 })
        .expect(400);
      await request(app.getHttpServer())
        .patch(`${url}/${second.body.data.id}`)
        .set('Authorization', bearer(member))
        .send({ title: 'Forbidden' })
        .expect(403);
      await request(app.getHttpServer())
        .patch(`${url}/${second.body.data.id}`)
        .set('Authorization', bearer(admin))
        .send({ title: null })
        .expect(400);
      const updated = await request(app.getHttpServer())
        .patch(`${url}/${second.body.data.id}`)
        .set('Authorization', bearer(admin))
        .send({
          content: 'Edited once for everyone',
          position: 0,
          startYear: 2026,
        })
        .expect(200);
      expect(updated.body.data.content).toBe('Edited once for everyone');
      const changed = await request(app.getHttpServer()).get(url).expect(200);
      const matches = changed.body.data.filter((lesson: { id: string }) =>
        lessonIds.includes(lesson.id),
      );
      expect(matches.map((lesson: { id: string }) => lesson.id)).toEqual([
        second.body.data.id,
        newYear.body.data.id,
        first.body.data.id,
      ]);
      expect(matches[0].content).toBe('Edited once for everyone');
      await request(app.getHttpServer())
        .delete(`${url}/${first.body.data.id}`)
        .set('Authorization', bearer(admin))
        .expect(200);
      await request(app.getHttpServer())
        .delete(`${url}/${first.body.data.id}`)
        .set('Authorization', bearer(admin))
        .expect(404);

      const sundayUrl = '/sunday-school-manual/lessons';
      await request(app.getHttpServer())
        .post(sundayUrl)
        .set('Authorization', bearer(member))
        .send(body)
        .expect(403);
      await request(app.getHttpServer())
        .post(sundayUrl)
        .set('Authorization', bearer(unprivilegedAdmin))
        .send(body)
        .expect(403);
      const sunday = await request(app.getHttpServer())
        .post(sundayUrl)
        .set('Authorization', bearer(admin))
        .send({ ...body, title: 'Sunday school', startYear: 2024 })
        .expect(201);
      lessonIds.push(sunday.body.data.id);
      const sundayYears = await request(app.getHttpServer())
        .get('/sunday-school-manual/years')
        .expect(200);
      expect(sundayYears.body.data).toEqual([
        { startYear: 2024, endYear: 2025, label: '2024/2025' },
      ]);
      const sundayList = await request(app.getHttpServer())
        .get(sundayUrl)
        .expect(200);
      expect(
        sundayList.body.data.map((lesson: { id: string }) => lesson.id),
      ).toEqual([sunday.body.data.id]);
      await request(app.getHttpServer())
        .patch(`${url}/${sunday.body.data.id}`)
        .set('Authorization', bearer(admin))
        .send({ title: 'Wrong manual' })
        .expect(404);
      await request(app.getHttpServer())
        .delete(`${sundayUrl}/${second.body.data.id}`)
        .set('Authorization', bearer(admin))
        .expect(404);
      await request(app.getHttpServer())
        .patch(`${sundayUrl}/${sunday.body.data.id}`)
        .set('Authorization', bearer(admin))
        .send({ content: 'Sunday update', startYear: 2027 })
        .expect(200);
      const updatedSundayYears = await request(app.getHttpServer())
        .get('/sunday-school-manual/years')
        .expect(200);
      expect(updatedSundayYears.body.data).toEqual([
        { startYear: 2027, endYear: 2028, label: '2027/2028' },
      ]);
      await request(app.getHttpServer())
        .delete(`${sundayUrl}/${sunday.body.data.id}`)
        .set('Authorization', bearer(admin))
        .expect(200);
    });
  },
);
