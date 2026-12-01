import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';
import {
  FeedbackController,
  RecognitionFeedbackController,
} from '../src/recognition-feedback/recognition-feedback.controller';
import {
  ListRecognitionFeedbackDto,
  RecipientQueryDto,
  SubmitFeedbackDto,
  SubmitRecognitionDto,
} from '../src/recognition-feedback/recognition-feedback.dto';

for (const [controller, method, types] of [
  [RecognitionFeedbackController, 'submit', [SubmitRecognitionDto]],
  [RecognitionFeedbackController, 'list', [ListRecognitionFeedbackDto]],
  [RecognitionFeedbackController, 'recipients', [RecipientQueryDto]],
  [FeedbackController, 'submit', [SubmitFeedbackDto]],
  [FeedbackController, 'list', [ListRecognitionFeedbackDto]],
] as const) {
  Reflect.defineMetadata(
    'design:paramtypes',
    types,
    controller.prototype,
    method,
  );
}

const secret = 'test-access-secret';
const bearer = `Bearer ${sign({ sub: 'user-1', type: 'access', ver: 0 }, secret, { expiresIn: '5m' })}`;
const recipientId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const recognitionId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12';
const date = new Date('2026-01-01T00:00:00Z');
const admin = {
  id: 'user-1',
  email: 'admin@example.test',
  isActive: true,
  emailVerified: true,
  isSuspended: false,
  tokenVersion: 0,
  roles: [{ name: 'admin', scopes: [] }],
  permissionProfile: null,
  member: null,
};

describe('recognition and feedback (e2e)', () => {
  let app: INestApplication;
  const findUser = vi.fn();
  const findMembers = vi.fn();
  const findGroup = vi.fn();
  const findGroupMembers = vi.fn();
  const findRecipient = vi.fn();
  const eligibleUsers = vi.fn();
  const createRecognition = vi.fn();
  const findRecognitions = vi.fn();
  const notifications = vi.fn();
  const createFeedback = vi.fn();
  const findFeedback = vi.fn();

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', secret);
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    vi.resetAllMocks();
    findUser.mockResolvedValue(admin);
    findMembers.mockResolvedValue([]);
    findGroup.mockResolvedValue({ name: 'Choir' });
    findGroupMembers.mockResolvedValue([
      { member: { userId: 'one' } },
      { member: { userId: 'two' } },
    ]);
    findRecipient.mockResolvedValue({
      firstName: 'Ada',
      lastName: 'Example',
      userId: 'one',
    });
    eligibleUsers.mockResolvedValue([{ id: 'one' }]);
    createRecognition.mockImplementation(({ data }) =>
      Promise.resolve({ id: recognitionId, createdAt: date, ...data }),
    );
    notifications.mockResolvedValue({ count: 2 });
    createFeedback.mockResolvedValue({});
    findFeedback.mockResolvedValue([]);
    findRecognitions.mockResolvedValue([]);
    const prisma = {
      user: { findUnique: findUser, findMany: eligibleUsers },
      scope: {
        findMany: vi.fn().mockResolvedValue([{ name: 'feedback:read' }]),
      },
      member: { findMany: findMembers, findFirst: findRecipient },
      group: { findFirst: findGroup },
      groupMember: { findMany: findGroupMembers },
      recognition: { create: createRecognition, findMany: findRecognitions },
      notification: { createMany: notifications },
      feedback: { create: createFeedback, findMany: findFeedback },
      $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
    };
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

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('creates anonymous group recognition and notifies eligible unmuted members', async () => {
    const response = await request(app.getHttpServer())
      .post('/recognitions')
      .send({
        content: ' Thank you ',
        anonymous: true,
        recipientType: 'GROUP',
        recipientId,
      })
      .expect(201);
    expect(response.body.data).toEqual({
      id: recognitionId,
      content: 'Thank you',
      authorName: null,
      recipient: { type: 'GROUP', id: recipientId, name: 'Choir' },
      createdAt: date.toISOString(),
    });
    expect(createRecognition.mock.calls[0][0].data).not.toHaveProperty(
      'authorId',
    );
    expect(findGroupMembers).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          groupId: recipientId,
          member: {
            user: {
              isActive: true,
              isSuspended: false,
              emailVerified: true,
              notificationTypeMutes: { none: { type: 'RECOGNITION' } },
            },
          },
        },
      }),
    );
    expect(notifications.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        userId: 'one',
        type: 'RECOGNITION',
        targetId: recognitionId,
      }),
      expect.objectContaining({
        userId: 'two',
        type: 'RECOGNITION',
        targetId: recognitionId,
      }),
    ]);
  });

  it('allows visitors to name themselves and recognize registered individuals', async () => {
    const response = await request(app.getHttpServer())
      .post('/recognitions')
      .send({
        content: 'Great work',
        anonymous: false,
        authorName: ' Visitor ',
        recipientType: 'MEMBER',
        recipientId,
      })
      .expect(201);
    expect(response.body.data.authorName).toBe('Visitor');
    expect(response.body.data.recipient.name).toBe('Ada Example');
    expect(notifications.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ userId: 'one', targetKind: 'RECOGNITION' }),
    ]);
    expect(eligibleUsers.mock.calls[0][0].where.notificationTypeMutes).toEqual({
      none: { type: 'RECOGNITION' },
    });
  });

  it('exposes only the public recognition projection', async () => {
    findRecognitions.mockResolvedValue([
      {
        id: recognitionId,
        content: 'Thanks',
        authorName: null,
        recipientType: 'GROUP',
        recipientId,
        recipientName: 'Choir',
        createdAt: date,
        authorId: 'never-expose',
      },
    ]);
    const response = await request(app.getHttpServer())
      .get('/recognitions')
      .expect(200);
    expect(response.body.data.items[0]).toEqual({
      id: recognitionId,
      content: 'Thanks',
      authorName: null,
      recipient: { type: 'GROUP', id: recipientId, name: 'Choir' },
      createdAt: date.toISOString(),
    });
  });

  it('validates anonymity, recipient, search, and unexpected input', async () => {
    for (const body of [
      {
        content: 'x',
        anonymous: true,
        authorName: 'Name',
        recipientType: 'GROUP',
        recipientId,
      },
      { content: 'x', anonymous: false, recipientType: 'GROUP', recipientId },
      { content: 'x', anonymous: true, recipientType: 'OTHER', recipientId },
      {
        content: 'x',
        anonymous: true,
        recipientType: 'GROUP',
        recipientId,
        email: 'extra',
      },
    ])
      await request(app.getHttpServer())
        .post('/recognitions')
        .send(body)
        .expect(400);
    await request(app.getHttpServer())
      .get('/recognitions/recipients?q=%25%25')
      .expect(400);
    expect(createRecognition).not.toHaveBeenCalled();
    findGroup.mockResolvedValue(null);
    await request(app.getHttpServer())
      .post('/recognitions')
      .send({
        content: 'x',
        anonymous: true,
        recipientType: 'GROUP',
        recipientId,
      })
      .expect(404);
  });

  it('permits anonymous public feedback without retaining a name or account', async () => {
    await request(app.getHttpServer())
      .post('/feedback')
      .send({ content: ' Private feedback ', anonymous: true })
      .expect(202, { message: 'Success', data: null });
    expect(createFeedback).toHaveBeenCalledWith({
      data: { content: 'Private feedback', authorName: null },
    });
    await request(app.getHttpServer())
      .post('/feedback')
      .send({ content: 'x', anonymous: true, authorName: 'Name' })
      .expect(400);
  });

  it('restricts feedback to explicitly scoped admin profiles', async () => {
    await request(app.getHttpServer()).get('/feedback').expect(401);
    for (const user of [
      admin,
      {
        ...admin,
        roles: [{ name: 'admin', scopes: [{ name: 'feedback:read' }] }],
      },
      {
        ...admin,
        roles: [{ name: 'member', scopes: [] }],
        permissionProfile: { scopes: [{ name: 'feedback:read' }] },
      },
      { ...admin, roles: [{ name: 'member', scopes: [] }], isSuperAdmin: true },
    ]) {
      findUser.mockResolvedValue(user);
      await request(app.getHttpServer())
        .get('/feedback')
        .set('Authorization', bearer)
        .expect(403);
    }
    expect(findFeedback).not.toHaveBeenCalled();
    findUser.mockResolvedValue({
      ...admin,
      permissionProfile: { scopes: [{ name: 'feedback:read' }] },
    });
    findFeedback.mockResolvedValue([
      {
        id: recognitionId,
        content: 'private',
        authorName: null,
        createdAt: date,
      },
    ]);
    const response = await request(app.getHttpServer())
      .get('/feedback')
      .set('Authorization', bearer)
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.items[0].content).toBe('private');
    findUser.mockResolvedValue({ ...admin, isSuperAdmin: true });
    await request(app.getHttpServer())
      .get('/feedback')
      .set('Authorization', bearer)
      .expect(200);
  });

  it('rate limits invalid public submissions and does not log submitted content on failure', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    createFeedback.mockRejectedValue(new Error('secret feedback'));
    await request(app.getHttpServer())
      .post('/feedback')
      .send({ content: 'secret feedback', anonymous: true })
      .expect(500);
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret feedback');
    for (let i = 0; i < 4; i++)
      await request(app.getHttpServer())
        .post('/feedback')
        .send({ content: '', anonymous: true })
        .expect(400);
    await request(app.getHttpServer())
      .post('/feedback')
      .send({ content: 'x', anonymous: true })
      .expect(429);
  });
});
