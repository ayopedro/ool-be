import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readHymns, seedHymns } from '../prisma/hymn-seed';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { HymnsController } from '../src/hymns/hymns.controller';
import { HymnsService } from '../src/hymns/hymns.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('hymns with PostgreSQL', () => {
  let prisma: PrismaService;
  let app: INestApplication;
  const file = readHymns();
  const get = (path: string) => request(app.getHttpServer()).get(path);
  const numbers = (body: { number: number }[]) => body.map((h) => h.number);

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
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
    await seedHymns(prisma);
    const module = await Test.createTestingModule({
      controllers: [HymnsController],
      providers: [HymnsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    vi.unstubAllEnvs();
  });

  it('loading again leaves one copy and drops hymns no longer in the file', async () => {
    await prisma.hymn.create({
      data: {
        number: 5000,
        title: 'Removed',
        section: 'None',
        writers: [],
        verses: [],
        searchText: 'removed',
      },
    });
    await seedHymns(prisma);
    expect(await prisma.hymn.count()).toBe(file.length);
  });

  it('lists every hymn in book order', async () => {
    const { body } = await get('/hymns').expect(200);
    expect(numbers(body)).toEqual(file.map((hymn) => hymn.number));
    expect(Object.keys(body[0]).sort()).toEqual(['number', 'section', 'title']);
  });

  it('finds a hymn by title, words and number, however it is typed', async () => {
    const title = await get('/hymns').query({ q: 'WONDROUS cross' });
    expect(numbers(title.body)).toContain(115);
    const words = await get('/hymns').query({ q: "e'en now by faith" });
    expect(numbers(words.body)).toContain(17);
    const number = await get('/hymns').query({ q: '115' });
    expect(numbers(number.body)).toEqual([115]);
    const none = await get('/hymns').query({ q: '%' });
    expect(none.body).toEqual([]);
  });

  it('reads one hymn and skips missing numbers either side', async () => {
    const { body } = await get('/hymns/115').expect(200);
    const at = file.findIndex((hymn) => hymn.number === 115);
    expect(body).toEqual({
      ...file[at],
      rightsConfirmed: true,
      previousNumber: file[at - 1].number,
      nextNumber: file[at + 1].number,
    });
    await get('/hymns/1129').expect(404);
    await get('/hymns/abc').expect(400);
  });

  it('says when the rights to the words are not confirmed', async () => {
    const { body } = await get('/hymns/16').expect(200);
    expect(body).toMatchObject({ number: 16, rightsConfirmed: false });
  });
});
