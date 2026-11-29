import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { BulletinStorage } from '../src/bulletins/bulletin.storage';
import { PrismaService } from '../src/database/prisma.service';
import { Prisma } from '../src/generated/prisma/client';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

const userId = '8d1ba26f-d08f-4f4f-9f8c-f2f58ce914a1';
const id = '0363dc9c-b934-4431-8c82-a9bc2e74557c';
const bearer = `Bearer ${sign({ sub: userId, type: 'access', ver: 0 }, 'test-access-secret', { expiresIn: '5m' })}`;
type Row = {
  id: string;
  sundayDate: Date;
  title: string | null;
  objectKey: string;
  createdAt: Date;
};

describe('bulletins', () => {
  let app: INestApplication;
  let row: Row | null;
  let role: string;
  let scopes: { name: string }[];
  let pdf: Buffer;
  let objects: Map<string, Buffer>;
  const put = vi.fn(async (key: string, data: Buffer) => {
    objects.set(key, data);
  });
  const findUnique = vi.fn(
    async ({ where }: { where: { id?: string; sundayDate?: Date } }) => {
      if (!row) return null;
      if (where.id && where.id !== row.id) return null;
      if (
        where.sundayDate &&
        where.sundayDate.getTime() !== row.sundayDate.getTime()
      )
        return null;
      return row;
    },
  );
  const create = vi.fn(
    async ({
      data,
    }: {
      data: { sundayDate: Date; title: string | null; objectKey: string };
    }) => {
      row = { ...data, id, createdAt: new Date('2026-11-29T00:00:00Z') };
      return row;
    },
  );
  const updateMany = vi.fn(
    async ({ data }: { data: { objectKey: string } }) => {
      if (!row) return { count: 0 };
      row = { ...row, ...data };
      return { count: 1 };
    },
  );
  const findMany = vi.fn(async () => (row ? [row] : []));

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    row = null;
    role = 'admin';
    scopes = [{ name: 'bulletins:write' }];
    objects = new Map();
    vi.clearAllMocks();
    const doc = await PDFDocument.create();
    doc.addPage();
    pdf = Buffer.from(await doc.save());

    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        user: {
          findUnique: vi.fn(async () => ({
            id: userId,
            isActive: true,
            emailVerified: true,
            isSuspended: false,
            tokenVersion: 0,
            role: { name: role, scopes },
            permissionProfile: null,
          })),
        },
        bulletin: {
          findMany,
          findUnique,
          findUniqueOrThrow: vi.fn(async () => row),
          create,
          updateMany,
        },
        auditEvent: { create: vi.fn().mockResolvedValue({}) },
      })
      .overrideProvider(BulletinStorage)
      .useValue({
        put,
        get: vi.fn(async (key: string) => objects.get(key)),
      })
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .overrideProvider(AuthTokenStore)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('creates, lists and serves public PDFs, then atomically replaces them', async () => {
    const created = await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .field('title', '  First Sunday  ')
      .attach('file', pdf, 'bulletin.pdf')
      .expect(201);
    expect(created.body.data).toEqual({
      id,
      sundayDate: '2026-11-29',
      title: 'First Sunday',
      createdAt: '2026-11-29T00:00:00.000Z',
    });
    const listed = await request(app.getHttpServer())
      .get('/bulletins')
      .expect(200);
    expect(listed.body.data).toEqual([created.body.data]);
    expect(findMany).toHaveBeenCalledWith({
      select: { id: true, sundayDate: true, title: true, createdAt: true },
      orderBy: { sundayDate: 'desc' },
    });
    const response = await request(app.getHttpServer())
      .get(`/bulletins/${id}/pdf`)
      .expect(200);
    expect(response.headers['content-type']).toMatch(/^application\/pdf/);
    expect(response.headers['content-disposition']).toMatch(/^inline;/);
    expect(response.headers['content-security-policy']).toContain('sandbox');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.body).toEqual(pdf);
    const download = await request(app.getHttpServer())
      .get(`/bulletins/${id}/pdf?download=1`)
      .expect(200);
    expect(download.headers['content-disposition']).toMatch(/^attachment;/);

    const oldKey = row!.objectKey;
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.addPage();
    const replacement = Buffer.from(await doc.save());
    const replaced = await request(app.getHttpServer())
      .put(`/bulletins/${id}/pdf`)
      .set('Authorization', bearer)
      .attach('file', replacement, 'updated.pdf')
      .expect(200);
    expect(replaced.body.data).toEqual(created.body.data);
    expect(row!.objectKey).not.toBe(oldKey);
    expect(objects.get(oldKey)).toEqual(pdf);
    expect(
      (
        await request(app.getHttpServer())
          .get(`/bulletins/${id}/pdf`)
          .expect(200)
      ).body,
    ).toEqual(replacement);
  });

  it('accepts omitted titles for existing clients and preserves them on replacement', async () => {
    const created = await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(201);
    expect(created.body.data.title).toBeNull();
    expect(
      (await request(app.getHttpServer()).get('/bulletins')).body.data[0].title,
    ).toBeNull();
    const replaced = await request(app.getHttpServer())
      .put(`/bulletins/${id}/pdf`)
      .set('Authorization', bearer)
      .attach('file', pdf, 'b.pdf')
      .expect(200);
    expect(replaced.body.data.title).toBeNull();
  });

  it('returns a legacy bulletin without a title', async () => {
    row = {
      id,
      sundayDate: new Date('2026-11-29T00:00:00Z'),
      title: null,
      objectKey: 'bulletins/legacy.pdf',
      createdAt: new Date('2026-11-29T00:00:00Z'),
    };
    const listed = await request(app.getHttpServer())
      .get('/bulletins')
      .expect(200);
    expect(listed.body.data[0].title).toBeNull();
  });

  it('validates titles before uploading the PDF', async () => {
    for (const title of ['', '   ', 'x'.repeat(201)]) {
      await request(app.getHttpServer())
        .post('/bulletins')
        .set('Authorization', bearer)
        .field('sundayDate', '2026-11-29')
        .field('title', title)
        .attach('file', pdf, 'b.pdf')
        .expect(400);
    }
    expect(put).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .field('title', 'First')
      .field('title', 'Second')
      .attach('file', pdf, 'b.pdf')
      .expect(400);
    expect(put).not.toHaveBeenCalled();
    const created = await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .field('title', 'x'.repeat(200))
      .attach('file', pdf, 'b.pdf')
      .expect(201);
    expect(created.body.data.title).toBe('x'.repeat(200));
  });

  it('enforces admin and scope before accepting uploads', async () => {
    await request(app.getHttpServer())
      .post('/bulletins')
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(401);
    scopes = [];
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(403);
    scopes = [{ name: 'bulletins:write' }];
    role = 'member';
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(403);
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects invalid dates, fake PDFs, excessive files and duplicate Sundays', async () => {
    for (const date of ['2026-11-30', '2026-02-29', '2026-11-29T00:00:00Z']) {
      await request(app.getHttpServer())
        .post('/bulletins')
        .set('Authorization', bearer)
        .field('sundayDate', date)
        .attach('file', pdf, 'b.pdf')
        .expect(400);
    }
    for (const fake of [
      Buffer.from('not pdf'),
      Buffer.from('%PDF-1.7\nfake\n%%EOF'),
    ]) {
      await request(app.getHttpServer())
        .post('/bulletins')
        .set('Authorization', bearer)
        .field('sundayDate', '2026-11-29')
        .attach('file', fake, 'b.pdf')
        .expect(400);
    }
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', Buffer.alloc(10 * 1024 * 1024 + 1), 'b.pdf')
      .expect(413);
    expect(put).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(201);
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(409);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('keeps the previous file available when replacement storage or database fails', async () => {
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(201);
    const oldKey = row!.objectKey;
    put.mockRejectedValueOnce(new Error('storage unavailable'));
    await request(app.getHttpServer())
      .put(`/bulletins/${id}/pdf`)
      .set('Authorization', bearer)
      .attach('file', pdf, 'b.pdf')
      .expect(500);
    updateMany.mockRejectedValueOnce(new Error('database unavailable'));
    await request(app.getHttpServer())
      .put(`/bulletins/${id}/pdf`)
      .set('Authorization', bearer)
      .attach('file', pdf, 'b.pdf')
      .expect(500);
    expect(row!.objectKey).toBe(oldKey);
    expect(
      (
        await request(app.getHttpServer())
          .get(`/bulletins/${id}/pdf`)
          .expect(200)
      ).body,
    ).toEqual(pdf);
  });

  it('accepts a valid PDF at the 10 MiB limit', async () => {
    const eof = Buffer.from('\n%%EOF');
    const max = Buffer.concat([
      pdf,
      Buffer.alloc(10 * 1024 * 1024 - pdf.length - eof.length, 32),
      eof,
    ]);
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', max, 'b.pdf')
      .expect(201);
  });

  it('handles a duplicate-date race and a missing bulletin without publishing metadata', async () => {
    create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await request(app.getHttpServer())
      .post('/bulletins')
      .set('Authorization', bearer)
      .field('sundayDate', '2026-11-29')
      .attach('file', pdf, 'b.pdf')
      .expect(409);
    await request(app.getHttpServer()).get(`/bulletins/${id}/pdf`).expect(404);
    await request(app.getHttpServer())
      .put(`/bulletins/${id}/pdf`)
      .set('Authorization', bearer)
      .attach('file', pdf, 'b.pdf')
      .expect(404);
    expect(put).toHaveBeenCalledTimes(1);
  });
});
