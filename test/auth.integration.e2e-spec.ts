import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { Scopes } from '../src/common/decorators/scopes.decorator';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

const databaseUrl = process.env.TEST_DATABASE_URL;
const accessSecret = 'test-access-secret';
const refreshSecret = 'test-refresh-secret';
const suffix = randomUUID();
const roleName = `integration-role-${suffix}`;
const scopeName = `integration-scope-${suffix}`;
const email = `integration-${suffix}@example.test`;

@Controller('integration-auth')
class IntegrationAuthController {
  @Get()
  @Scopes(scopeName)
  get() {
    return 'ok';
  }
}

describe.skipIf(!databaseUrl)('authentication with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  let userId: string;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('JWT_ACCESS_SECRET', accessSecret);
    vi.stubEnv('JWT_REFRESH_SECRET', refreshSecret);
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    prisma = new PrismaService(
      new ConfigService<AppConfig, true>(configuration()),
    );
    await prisma.scope.create({ data: { name: scopeName } });
    const role = await prisma.role.create({
      data: { name: roleName },
    });
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: 'unused',
        roles: { connect: { id: role.id } },
        emailVerified: true,
      },
    });
    userId = user.id;
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [IntegrationAuthController],
    })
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
      await prisma.user.deleteMany({ where: { email } });
      await prisma.role.deleteMany({ where: { name: roleName } });
      await prisma.scope.deleteMany({ where: { name: scopeName } });
      await prisma.$disconnect();
    }
    if (app) await app.close();
    vi.unstubAllEnvs();
  });

  it('uses current database grants and rejects inactive users', async () => {
    const bearer = `Bearer ${sign({ sub: userId, type: 'access', ver: 0 }, accessSecret, { expiresIn: '5m' })}`;
    await request(app.getHttpServer())
      .get('/integration-auth')
      .set('Authorization', bearer)
      .expect(403);

    await prisma.role.update({
      where: { name: roleName },
      data: { scopes: { connect: { name: scopeName } } },
    });
    await request(app.getHttpServer())
      .get('/integration-auth')
      .set('Authorization', bearer)
      .expect(200);
    await prisma.user.update({
      where: { id: userId },
      data: { isActive: false },
    });
    await request(app.getHttpServer())
      .get('/integration-auth')
      .set('Authorization', bearer)
      .expect(401);
  });
});
