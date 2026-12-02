import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AuthGuard } from '../auth/auth.guard';
import { ScopesGuard } from '../auth/scopes.guard';
import type { AuthTokenStore } from '../auth/auth-token.store';
import type { AppConfig } from '../config/configuration';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../database/prisma.service';
import { TestimoniesController } from './testimonies.controller';
import { SubmitTestimonyDto } from './testimonies.dto';
import { TestimoniesService } from './testimonies.service';

Reflect.defineMetadata(
  'design:paramtypes',
  [Object, SubmitTestimonyDto],
  TestimoniesController.prototype,
  'submit',
);

describe('testimony HTTP authorization and validation', () => {
  let app: INestApplication;
  const service = {
    submit: vi.fn().mockResolvedValue({ id: 'submitted' }),
    publicList: vi.fn().mockResolvedValue([]),
    pending: vi.fn().mockResolvedValue([]),
    review: vi.fn().mockResolvedValue({}),
    wall: vi.fn().mockResolvedValue([]),
    setReaction: vi.fn().mockResolvedValue(undefined),
  };
  const users = {
    member: {
      roles: [{ name: 'member', scopes: [{ name: 'testimonies:moderate' }] }],
    },
    admin: {
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfiles: [{ scopes: [{ name: 'testimonies:moderate' }] }],
    },
    unscoped: {
      roles: [{ name: 'admin', scopes: [{ name: 'testimonies:moderate' }] }],
      permissionProfiles: [{ scopes: [] }],
    },
  };
  const secret = 'test-secret';
  const token = (id: string) =>
    `Bearer ${sign({ sub: id, type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
  const id = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TestimoniesController],
      providers: [{ provide: TestimoniesService, useValue: service }],
    }).compile();
    app = module.createNestApplication();
    const reflector = app.get(Reflector);
    const prisma = {
      user: {
        findUnique: ({ where }: { where: { id: keyof typeof users } }) => {
          const user = users[where.id];
          return (
            user && {
              id: where.id,
              email: 'user@example.test',
              isActive: true,
              emailVerified: true,
              isSuspended: false,
              tokenVersion: 0,
              ...user,
            }
          );
        },
      },
    } as unknown as PrismaService;
    const config = new ConfigService<AppConfig, true>({
      jwt: { accessSecret: secret },
    });
    app.useGlobalGuards(
      new AuthGuard(
        reflector,
        new JwtService(),
        config,
        prisma,
        {} as AuthTokenStore,
      ),
      new ScopesGuard(reflector),
    );
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
  });

  afterAll(async () => app.close());
  beforeEach(() => vi.clearAllMocks());

  it('requires authentication and validates submission content and attribution', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/testimonies')
      .send({ content: 'Story', anonymous: true })
      .expect(401);
    for (const body of [
      { content: '  ', anonymous: true },
      { content: 'x'.repeat(5001), anonymous: true },
      { content: 'Story' },
      { content: 'Story', anonymous: 'true' },
      { content: 'Story', anonymous: true, status: 'APPROVED' },
    ]) {
      await request(server)
        .post('/testimonies')
        .set('Authorization', token('member'))
        .send(body)
        .expect(400);
    }
    await request(server)
      .post('/testimonies')
      .set('Authorization', token('member'))
      .send({ content: 'Story', anonymous: true })
      .expect(201);
    expect(service.submit).toHaveBeenCalledWith('member', {
      content: 'Story',
      anonymous: true,
    });
  });

  it('allows public listing but restricts both moderation routes to scoped admins', async () => {
    const server = app.getHttpServer();
    await request(server).get('/testimonies').expect(200);
    for (const endpoint of [
      '/testimonies/pending',
      `/testimonies/${id}/approve`,
      `/testimonies/${id}/reject`,
    ]) {
      const call = () =>
        endpoint.endsWith('pending')
          ? request(server).get(endpoint)
          : request(server).post(endpoint);
      await call().expect(401);
      await call().set('Authorization', token('member')).expect(403);
      await call().set('Authorization', token('unscoped')).expect(403);
      await call()
        .set('Authorization', token('admin'))
        .expect(endpoint.endsWith('pending') ? 200 : 201);
    }
    await request(server)
      .post('/testimonies/not-a-uuid/approve')
      .set('Authorization', token('admin'))
      .expect(400);
    expect(service.review).toHaveBeenCalledWith(id, 'APPROVED');
    expect(service.review).toHaveBeenCalledWith(id, 'REJECTED');
  });
});

describe('testimony service', () => {
  const member = { findUnique: vi.fn() };
  const testimony = {
    create: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
  };
  const feedReaction = {
    groupBy: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
  };
  const reacted = vi.fn();
  const transaction = vi.fn((fn) => fn({ testimony }));
  const service = new TestimoniesService(
    {
      member,
      testimony,
      feedReaction,
      $transaction: transaction,
    } as unknown as PrismaService,
    { reacted } as unknown as NotificationsService,
  );

  beforeEach(() => vi.resetAllMocks());

  it('requires a member profile and always creates a pending submission', async () => {
    member.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'member-id' });
    await expect(
      service.submit('user-id', { content: 'Story', anonymous: true }),
    ).rejects.toMatchObject({ status: 404 });
    testimony.create.mockResolvedValue({ id: 'story', status: 'PENDING' });
    await service.submit('user-id', { content: 'Story', anonymous: true });
    expect(testimony.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { authorId: 'member-id', content: 'Story', anonymous: true },
        select: expect.not.objectContaining({ authorId: true, author: true }),
      }),
    );
  });

  it('queries only approved testimonies and never exposes anonymous identity', async () => {
    const date = new Date();
    testimony.findMany.mockResolvedValue([
      {
        id: '1',
        content: 'A',
        anonymous: true,
        createdAt: date,
        author: { firstName: 'Secret', lastName: 'Person' },
      },
      {
        id: '2',
        content: 'B',
        anonymous: false,
        createdAt: date,
        author: { firstName: 'Jane', lastName: 'Doe' },
      },
    ]);
    expect(await service.publicList()).toEqual([
      { id: '1', content: 'A', authorName: null, createdAt: date },
      { id: '2', content: 'B', authorName: 'Jane Doe', createdAt: date },
    ]);
    expect(testimony.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'APPROVED' } }),
    );
    await service.pending();
    expect(testimony.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { status: 'PENDING' } }),
    );
  });

  it('atomically decides only pending submissions and distinguishes missing from reviewed', async () => {
    transaction.mockImplementation((fn) => fn({ testimony }));
    testimony.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValue({ count: 0 });
    testimony.findUniqueOrThrow.mockResolvedValue({ status: 'APPROVED' });
    await expect(service.review('id', 'APPROVED')).resolves.toEqual({
      status: 'APPROVED',
    });
    expect(testimony.updateMany).toHaveBeenCalledWith({
      where: { id: 'id', status: 'PENDING' },
      data: { status: 'APPROVED' },
    });
    testimony.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'id' });
    await expect(service.review('id', 'REJECTED')).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.review('id', 'REJECTED')).rejects.toMatchObject({
      status: 409,
    });
  });

  it('shows approved testimonies plus my own with reactions, hiding others’ anonymous names', async () => {
    member.findUnique.mockResolvedValue({
      id: 'me',
      firstName: 'Me',
      lastName: 'Member',
    });
    const createdAt = new Date();
    const base = { content: 'Story', createdAt, status: 'APPROVED' };
    testimony.findMany.mockResolvedValue([
      {
        ...base,
        id: 'mine',
        authorId: 'me',
        anonymous: true,
        status: 'PENDING',
        author: { firstName: 'Me', lastName: 'Member' },
      },
      {
        ...base,
        id: 'other',
        authorId: 'x',
        anonymous: true,
        author: { firstName: 'Sam', lastName: 'Other' },
      },
    ]);
    feedReaction.groupBy.mockResolvedValue([
      { testimonyId: 'other', reaction: 'PRAY', _count: { _all: 2 } },
    ]);
    feedReaction.findMany.mockResolvedValue([
      { testimonyId: 'other', reaction: 'PRAY' },
    ]);
    const { items: result, nextCursor } = await service.wall('user-id');
    expect(nextCursor).toBeNull();
    expect(testimony.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ OR: [{ status: 'APPROVED' }, { authorId: 'me' }] }] },
      }),
    );
    expect(result[0]).toMatchObject({
      isOwner: true,
      authorName: 'Me Member',
      status: 'PENDING',
      myReaction: null,
    });
    expect(result[1]).toMatchObject({
      isOwner: false,
      authorName: null,
      myReaction: 'PRAY',
    });
    expect(result[1].reactionCounts.PRAY).toBe(2);
  });

  it('paginates the wall with an opaque cursor and rejects invalid ones', async () => {
    member.findUnique.mockResolvedValue({
      id: 'me',
      firstName: 'A',
      lastName: 'B',
    });
    const rows = [1, 2, 3].map((n) => ({
      id: `t${n}`,
      content: 'Story',
      anonymous: false,
      status: 'APPROVED',
      authorId: 'x',
      createdAt: new Date(2026, 0, 4 - n),
      author: { firstName: 'Sam', lastName: 'Other' },
    }));
    testimony.findMany.mockResolvedValue(rows);
    feedReaction.groupBy.mockResolvedValue([]);
    feedReaction.findMany.mockResolvedValue([]);
    const first = await service.wall('user-id', { limit: 2 });
    expect(first.items.map(({ id }) => id)).toEqual(['t1', 't2']);
    expect(testimony.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 3 }),
    );
    expect(first.nextCursor).toEqual(expect.any(String));
    await service.wall('user-id', { cursor: first.nextCursor! });
    expect(testimony.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            expect.anything(),
            {
              OR: [
                { createdAt: { lt: rows[1].createdAt } },
                { createdAt: rows[1].createdAt, id: { lt: 't2' } },
              ],
            },
          ],
        },
      }),
    );
    await expect(
      service.wall('user-id', { cursor: 'nope' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('reacts only to approved testimonies and notifies the author on new reactions', async () => {
    member.findUnique.mockResolvedValue({
      id: 'me',
      firstName: 'Me',
      lastName: 'Member',
    });
    testimony.findFirst = vi.fn().mockResolvedValue(null);
    await expect(
      service.setReaction('user-id', 'story', 'LIKE' as never),
    ).rejects.toMatchObject({ status: 404 });
    expect(testimony.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'story', status: 'APPROVED' } }),
    );

    testimony.findFirst.mockResolvedValue({
      id: 'story',
      author: { userId: 'author-user' },
    });
    feedReaction.findUnique.mockResolvedValue(null);
    await service.setReaction('user-id', 'story', 'LOVE' as never);
    expect(reacted).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'author-user',
        kind: 'TESTIMONY',
        id: 'story',
      }),
    );

    reacted.mockClear();
    feedReaction.findUnique.mockResolvedValue({ reaction: 'LOVE' });
    await service.setReaction('user-id', 'story', 'LOVE' as never);
    await service.setReaction('user-id', 'story', null);
    expect(reacted).not.toHaveBeenCalled();
    expect(feedReaction.deleteMany).toHaveBeenCalledWith({
      where: { memberId: 'me', testimonyId: 'story' },
    });
  });
});
