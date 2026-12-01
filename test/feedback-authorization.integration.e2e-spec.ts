import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import { FeedbackController } from '../src/recognition-feedback/recognition-feedback.controller';
import { ListRecognitionFeedbackDto } from '../src/recognition-feedback/recognition-feedback.dto';

Reflect.defineMetadata(
  'design:paramtypes',
  [ListRecognitionFeedbackDto],
  FeedbackController.prototype,
  'list',
);

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'feedback-integration-secret';
const suffix = randomUUID();

describe.skipIf(!databaseUrl)('feedback authorization with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  let roleId: string;
  let createdRole = false;
  let scopeAlreadyGranted = false;
  let profileId: string;
  let superId: string;
  let ordinaryId: string;
  let staffId: string;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    vi.stubEnv('JWT_ACCESS_SECRET', secret);
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    prisma = new PrismaService(
      new ConfigService<AppConfig, true>(configuration()),
    );
    const scope = await prisma.scope.findUniqueOrThrow({
      where: { name: 'feedback:read' },
    });
    const existingRole = await prisma.role.findUnique({
      where: { name: 'admin' },
      include: { scopes: true },
    });
    const role =
      existingRole ??
      (await prisma.role.create({
        data: { name: 'admin' },
        include: { scopes: true },
      }));
    roleId = role.id;
    createdRole = !existingRole;
    scopeAlreadyGranted = role.scopes.some((item) => item.id === scope.id);
    await prisma.role.update({
      where: { id: roleId },
      data: { scopes: { connect: { id: scope.id } } },
    });
    const profile = await prisma.permissionProfile.create({
      data: {
        name: `feedback-${suffix}`,
        scopes: { connect: { id: scope.id } },
      },
    });
    profileId = profile.id;
    const [superAdmin, ordinary, staff] = await Promise.all([
      prisma.user.create({
        data: {
          email: `super-${suffix}@example.test`,
          roles: { connect: { id: roleId } },
          emailVerified: true,
          isSuperAdmin: true,
        },
      }),
      prisma.user.create({
        data: {
          email: `ordinary-${suffix}@example.test`,
          roles: { connect: { id: roleId } },
          emailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: `staff-${suffix}@example.test`,
          roles: { connect: { id: roleId } },
          emailVerified: true,
          permissionProfileId: profileId,
        },
      }),
    ]);
    superId = superAdmin.id;
    ordinaryId = ordinary.id;
    staffId = staff.id;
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
    await app?.close();
    if (prisma) {
      await prisma.user.deleteMany({
        where: { id: { in: [superId, ordinaryId, staffId].filter(Boolean) } },
      });
      if (profileId)
        await prisma.permissionProfile.deleteMany({ where: { id: profileId } });
      if (roleId && createdRole)
        await prisma.role.deleteMany({ where: { id: roleId } });
      else if (roleId && !scopeAlreadyGranted)
        await prisma.role.update({
          where: { id: roleId },
          data: { scopes: { disconnect: { name: 'feedback:read' } } },
        });
      await prisma.$disconnect();
    }
    vi.unstubAllEnvs();
  });

  it('uses the real guard to authorize a super admin and scoped staff, not a shared-role-only admin', async () => {
    const bearer = (id: string) =>
      `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
    await request(app.getHttpServer()).get('/feedback').expect(401);
    await request(app.getHttpServer())
      .get('/feedback')
      .set('Authorization', bearer(superId))
      .expect(200);
    await request(app.getHttpServer())
      .get('/feedback')
      .set('Authorization', bearer(staffId))
      .expect(200);
    await request(app.getHttpServer())
      .get('/feedback')
      .set('Authorization', bearer(ordinaryId))
      .expect(403);
    const superMe = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', bearer(superId))
      .expect(200);
    expect(superMe.body.data.isSuperAdmin).toBe(true);
    expect(superMe.body.data.scopes).toContain('feedback:read');
    const ordinaryMe = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', bearer(ordinaryId))
      .expect(200);
    expect(ordinaryMe.body.data.scopes).not.toContain('feedback:read');
  });
});
