import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { ukNow } from '../src/common/uk-time';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

const databaseUrl = process.env.TEST_DATABASE_URL;
const secret = 'devotionals-test-secret';
const suffix = randomUUID();
const HEADER =
  'date,title,memory_verse,memory_verse_text,bible_reading,message\n';
const row = (date: string, title: string) =>
  `${date},${title},John 3:16,Sample verse,John 3:1-5,Sample message\n`;

// Years no real import would use, so the test never touches real rows.
const past = ['1901-03-01', '1901-03-02', '1901-03-04'];

describe.skipIf(!databaseUrl)('devotionals with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  const ids: Record<string, string> = {};
  const email = (name: string) => `devotionals-${name}-${suffix}@example.test`;
  const as = (name: string) =>
    `Bearer ${sign({ sub: ids[name], type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
  const upload = (csv: string, name = 'admin', audience = 'ADULT') =>
    request(app.getHttpServer())
      .post('/devotionals/import')
      .set('Authorization', as(name))
      .field('audience', audience)
      .attach('file', Buffer.from(csv), 'devotionals.csv');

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
    const role = await prisma.role.upsert({
      where: { name: 'admin' },
      create: { name: 'admin' },
      update: {},
    });
    const profile = await prisma.permissionProfile.create({
      data: {
        name: `devotionals-${suffix}`,
        scopes: { connect: { name: 'devotionals:manage' } },
      },
    });
    for (const name of ['admin', 'other']) {
      const user = await prisma.user.create({
        data: {
          email: email(name),
          emailVerified: true,
          roles: { connect: { id: role.id } },
          ...(name === 'admin' && {
            permissionProfiles: { connect: { id: profile.id } },
          }),
        },
      });
      ids[name] = user.id;
    }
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
      await prisma.devotional.deleteMany({
        where: {
          OR: [
            { date: { startsWith: '1901-' } },
            { date: { startsWith: '2999-' } },
          ],
        },
      });
      await prisma.auditEvent.deleteMany({
        where: { userId: { in: Object.values(ids) } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: Object.values(ids) } },
      });
      await prisma.permissionProfile.deleteMany({
        where: { name: `devotionals-${suffix}` },
      });
    }
    await app?.close();
    vi.unstubAllEnvs();
  });

  it('lets only admins with the scope import, see totals or remove', async () => {
    const server = app.getHttpServer();
    const csv = HEADER + row(past[0], 'First');
    await request(server).post('/devotionals/import').expect(401);
    await upload(csv, 'other').expect(403);
    await request(server)
      .get('/devotionals/summary')
      .set('Authorization', as('other'))
      .expect(403);
    await request(server)
      .delete('/devotionals/years/1901?audience=ADULT')
      .set('Authorization', as('other'))
      .expect(403);
    expect(await prisma.devotional.count({ where: { date: past[0] } })).toBe(0);
  });

  it('imports, reads, replaces and removes a year', async () => {
    const server = app.getHttpServer();
    const csv = HEADER + past.map((date) => row(date, `Day ${date}`)).join('');
    const imported = await upload(csv).expect(200);
    expect(imported.body.data).toMatchObject({
      imported: 3,
      replaced: 0,
      missingDates: ['1901-03-03'],
    });

    const day = await request(server)
      .get(`/devotionals/${past[1]}`)
      .expect(200);
    expect(day.body.data).toMatchObject({
      date: ukNow().date,
      devotional: {
        title: 'Day 1901-03-02',
        bibleReading: [{ text: 'John 3:1-5', passageId: 'JHN.3.1-5' }],
        previousDate: past[0],
        nextDate: past[2],
        audiences: ['ADULT'],
      },
    });
    await request(server)
      .get(`/devotionals/${past[1]}?audience=TEEN`)
      .expect(404);
    await request(server)
      .get(`/devotionals/${past[1]}?audience=KIDS`)
      .expect(400);

    // One bad row: nothing in the file is saved.
    const bad = await upload(
      HEADER + row(past[0], 'Changed') + row('nope', 'Bad'),
    ).expect(400);
    expect(bad.body.error.errors.file).toEqual([
      'Row 3: date must be YYYY-MM-DD or DD/MM/YYYY',
    ]);
    const replaced = await upload(HEADER + row(past[0], 'Changed')).expect(200);
    expect(replaced.body.data.replaced).toBe(1);
    const titles = await prisma.devotional.findMany({
      where: { date: { startsWith: '1901-' } },
      orderBy: { date: 'asc' },
      select: { title: true },
    });
    expect(titles.map((item) => item.title)).toEqual([
      'Changed',
      'Day 1901-03-02',
      'Day 1901-03-04',
    ]);

    await request(server)
      .delete('/devotionals/years/1901')
      .set('Authorization', as('admin'))
      .expect(400);
    const removed = await request(server)
      .delete('/devotionals/years/1901?audience=ADULT')
      .set('Authorization', as('admin'))
      .expect(200);
    expect(removed.body.data).toEqual({
      year: 1901,
      audience: 'ADULT',
      removed: 3,
    });
    expect(
      await prisma.auditEvent.count({
        where: {
          userId: ids.admin,
          action: { in: ['devotionals_import', 'devotionals_delete'] },
        },
      }),
    ).toBe(3);
  });

  it('keeps days that have not come yet private', async () => {
    await upload(HEADER + row('2999-01-01', 'Future')).expect(200);
    await request(app.getHttpServer())
      .get('/devotionals/2999-01-01')
      .expect(404);
    const today = await request(app.getHttpServer())
      .get('/devotionals/today')
      .expect(200);
    expect(today.body.data.date).toBe(ukNow().date);
  });

  it('refuses files that are missing or too big', async () => {
    await request(app.getHttpServer())
      .post('/devotionals/import')
      .set('Authorization', as('admin'))
      .field('audience', 'ADULT')
      .expect(400);
    await upload('x'.repeat(5 * 1024 * 1024 + 1)).expect(413);
  });
});
