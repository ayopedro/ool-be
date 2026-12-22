import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { MessagingService } from '../messaging/messaging.service';
import { QuestionBankService } from './question-bank.service';

const pastor = {
  id: 'u-pastor',
  email: 'pastor@example.com',
  emailVerified: true,
  roles: [{ name: 'admin', scopes: [{ name: 'questions:pastor' }] }],
  member: { firstName: 'James', lastName: 'O' },
} as unknown as AuthenticatedUser;

const teacher = {
  id: 'u-teacher',
  email: 'teacher@example.com',
  emailVerified: true,
  roles: [{ name: 'member', scopes: [] }],
  member: { firstName: 'Grace', lastName: 'Eze' },
} as unknown as AuthenticatedUser;

const member = {
  id: 'u-ada',
  email: 'ada@example.com',
  emailVerified: true,
  roles: [{ name: 'member', scopes: [] }],
  member: { firstName: 'Ada', lastName: 'Bello' },
} as unknown as AuthenticatedUser;

const question = {
  id: 'q1',
  audience: 'PASTOR',
  body: 'How do I forgive someone who hurt me?',
  askerUserId: null,
  anonymous: false,
  askerName: 'Sam',
  askerEmail: 'sam@example.com',
  status: 'NEW',
  answer: null,
  answeredAt: null,
  answeredByUserId: null,
  published: false,
  publicQuestion: null,
  publishedAt: null,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  asker: null,
  answeredBy: null,
};

function setup() {
  const prisma = {
    department: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'd-ss',
        slug: 'sunday-school',
        leaderUserId: 'u-leader',
      }),
    },
    departmentMembership: {
      findFirst: vi
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve(
            where.member.userId === 'u-teacher' ? { memberId: 'm1' } : null,
          ),
        ),
      findMany: vi
        .fn()
        .mockResolvedValue([{ member: { userId: 'u-teacher' } }]),
    },
    user: { findMany: vi.fn().mockResolvedValue([]) },
    notification: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    notificationTypeMute: { findFirst: vi.fn().mockResolvedValue(null) },
    askedQuestion: {
      create: vi
        .fn()
        .mockResolvedValue({ id: 'q1', audience: 'SUNDAY_SCHOOL' }),
      findUnique: vi.fn().mockResolvedValue(question),
      update: vi.fn().mockResolvedValue({}),
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
      groupBy: vi.fn().mockResolvedValue([]),
    },
  };
  const messaging = { sendAuth: vi.fn().mockResolvedValue(undefined) };
  return {
    prisma,
    messaging,
    bank: new QuestionBankService(
      prisma as unknown as PrismaService,
      messaging as unknown as MessagingService,
    ),
  };
}

describe('QuestionBankService', () => {
  it('lets the pastor answer pastor questions and the Sunday school answer theirs', async () => {
    const { bank } = setup();
    await expect(bank.audiences(pastor)).resolves.toEqual(['PASTOR']);
    await expect(bank.audiences(teacher)).resolves.toEqual(['SUNDAY_SCHOOL']);
    await expect(
      bank.audiences({ ...member, id: 'u-leader' } as AuthenticatedUser),
    ).resolves.toEqual(['SUNDAY_SCHOOL']);
    await expect(bank.audiences(member)).resolves.toEqual([]);
  });

  it('tells the Sunday school which department shows their questions', async () => {
    const { bank } = setup();
    await expect(bank.access(teacher)).resolves.toEqual({
      audiences: ['SUNDAY_SCHOOL'],
      sundaySchool: { id: 'd-ss', slug: 'sunday-school' },
    });
    await expect(bank.access(pastor)).resolves.toEqual({
      audiences: ['PASTOR'],
      sundaySchool: null,
    });
  });

  it('keeps pastor questions from the Sunday school and everyone else', async () => {
    const { bank } = setup();
    await expect(bank.list(member, { page: 1 })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      bank.list(teacher, { page: 1, audience: 'PASTOR' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      bank.answer(teacher, 'q1', { answer: 'Pray about it.' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('hides an anonymous member’s name but still lets them get the answer', async () => {
    const { bank, prisma } = setup();
    await bank.ask(
      {
        audience: 'SUNDAY_SCHOOL',
        question: 'What is grace?',
        anonymous: true,
      },
      member,
    );
    expect(prisma.askedQuestion.create.mock.calls[0][0].data).toMatchObject({
      askerUserId: 'u-ada',
      anonymous: true,
      askerName: null,
      askerEmail: null,
    });
    // The Sunday school is told there's a new question.
    expect(prisma.notification.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        userId: 'u-teacher',
        type: 'QUESTION_ASKED',
        targetKind: 'QUESTION',
      }),
      expect.objectContaining({ userId: 'u-leader' }),
    ]);
  });

  it('emails a visitor the answer and can publish it without their name', async () => {
    const { bank, prisma, messaging } = setup();
    const result = await bank.answer(pastor, 'q1', {
      answer: 'Forgiveness is a journey <with> God.',
      publish: true,
      publicQuestion: 'How do I forgive someone?',
    });
    expect(prisma.askedQuestion.update.mock.calls[0][0].data).toMatchObject({
      status: 'ANSWERED',
      published: true,
      publicQuestion: 'How do I forgive someone?',
      answeredByUserId: 'u-pastor',
    });
    expect(messaging.sendAuth).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'sam@example.com' }),
    );
    expect(messaging.sendAuth.mock.calls[0][0].html).toContain('&lt;with&gt;');
    expect(result.emailed).toBe(true);
  });

  it('tells a member their question was answered, and keeps the answer if email fails', async () => {
    const { bank, prisma, messaging } = setup();
    prisma.askedQuestion.findUnique.mockResolvedValue({
      ...question,
      askerUserId: 'u-ada',
      askerEmail: null,
    });
    await bank.answer(pastor, 'q1', { answer: 'Yes.' });
    expect(prisma.notification.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u-ada',
      type: 'QUESTION_ANSWERED',
      title: 'The pastor answered your question',
    });

    prisma.askedQuestion.findUnique.mockResolvedValue(question);
    messaging.sendAuth.mockRejectedValue(new Error('SMTP down'));
    const result = await bank.answer(pastor, 'q1', { answer: 'Yes.' });
    expect(result.emailed).toBe(false);
  });
});
