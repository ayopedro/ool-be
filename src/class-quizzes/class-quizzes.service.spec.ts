import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import {
  buildLayout,
  canSubmit,
  deadline,
  gradeEntry,
  storeAnswers,
} from './class-quiz-layout';
import { ClassQuizzesService } from './class-quizzes.service';

const questions = [
  {
    id: 'q1',
    prompt: 'Who built the ark?',
    options: ['Moses', 'Noah', 'David'],
    correctIndex: 1,
    explanation: 'Genesis 6',
  },
  {
    id: 'q2',
    prompt: 'Where was Jesus born?',
    options: ['Bethlehem', 'Nazareth'],
    correctIndex: 0,
    explanation: null,
  },
];

const quiz = {
  id: 'quiz1',
  code: 'abc234',
  title: 'Noah and the ark',
  description: null,
  status: 'OPEN',
  timeLimitMinutes: 10,
  closesAt: null,
  closedAt: null,
  shuffle: true,
  questions,
};

const member = {
  id: 'u1',
  email: 'Ada@Example.com',
  emailVerified: true,
} as AuthenticatedUser;

/** A fixed "random" so shuffles are predictable: always swaps with the first item. */
const first = () => 0;

describe('quiz layout', () => {
  it('shuffles questions and options per person, and can keep them in order', () => {
    expect(buildLayout(questions, false)).toEqual([
      { questionId: 'q1', options: [0, 1, 2] },
      { questionId: 'q2', options: [0, 1] },
    ]);
    const mixed = buildLayout(questions, true, first);
    expect(mixed.map((slot) => slot.questionId)).toEqual(['q2', 'q1']);
    expect(mixed[1].options).toEqual([1, 2, 0]);
  });

  it('marks answers given in shown positions against the original right answers', () => {
    const layout = [
      { questionId: 'q2', options: [1, 0] },
      { questionId: 'q1', options: [1, 2, 0] },
    ];
    // Shown: q2 = [Nazareth, Bethlehem]; q1 = [Noah, David, Moses].
    const stored = storeAnswers(layout, [
      { questionId: 'q2', choice: 1 },
      { questionId: 'q1', choice: 2 },
    ]);
    expect(stored).toEqual([
      { questionId: 'q2', choice: 0 },
      { questionId: 'q1', choice: 0 },
    ]);
    const graded = gradeEntry(questions, layout, stored!);
    expect(graded.score).toBe(1);
    expect(graded.results[1]).toMatchObject({
      options: ['Noah', 'David', 'Moses'],
      chosen: 2,
      correctIndex: 0,
      correct: false,
    });
  });

  it('counts blanks as wrong and refuses answers that don’t fit', () => {
    const layout = buildLayout(questions, false);
    const stored = storeAnswers(layout, [{ questionId: 'q1', choice: 1 }]);
    expect(gradeEntry(questions, layout, stored!).score).toBe(1);
    expect(storeAnswers(layout, [{ questionId: 'q9', choice: 0 }])).toBeNull();
    expect(storeAnswers(layout, [{ questionId: 'q2', choice: 5 }])).toBeNull();
  });

  it('ends at the time limit or the closing time, with two minutes’ grace', () => {
    const started = new Date('2026-12-06T10:00:00Z');
    expect(deadline(quiz, started)).toEqual(new Date('2026-12-06T10:10:00Z'));
    expect(
      deadline(
        { ...quiz, closesAt: new Date('2026-12-06T10:05:00Z') },
        started,
      ),
    ).toEqual(new Date('2026-12-06T10:05:00Z'));
    expect(canSubmit(quiz, started, new Date('2026-12-06T10:11:30Z'))).toBe(
      true,
    );
    expect(canSubmit(quiz, started, new Date('2026-12-06T10:12:30Z'))).toBe(
      false,
    );
    const closed = {
      ...quiz,
      status: 'CLOSED',
      closedAt: new Date('2026-12-06T10:03:00Z'),
    };
    expect(canSubmit(closed, started, new Date('2026-12-06T10:04:00Z'))).toBe(
      true,
    );
    expect(canSubmit(closed, started, new Date('2026-12-06T10:06:00Z'))).toBe(
      false,
    );
  });
});

function setup(existing: unknown = null) {
  const prisma = {
    classQuiz: { findUnique: vi.fn().mockResolvedValue(quiz) },
    classQuizEntry: {
      findUnique: vi.fn().mockResolvedValue(existing),
      findFirst: vi.fn().mockResolvedValue(existing),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({
            id: 'e1',
            submittedAt: null,
            answers: null,
            score: null,
            ...data,
          }),
        ),
    },
  };
  return {
    prisma,
    quizzes: new ClassQuizzesService(prisma as unknown as PrismaService),
  };
}

describe('ClassQuizzesService', () => {
  const now = new Date('2026-12-06T10:00:00Z');

  it('needs a name and email from guests, and gives each email one go', async () => {
    const { quizzes, prisma } = setup();
    await expect(
      quizzes.start('abc234', {}, undefined, now),
    ).rejects.toBeInstanceOf(BadRequestException);
    const started = await quizzes.start(
      'ABC234',
      { name: 'Grace Eze', email: 'grace@example.com' },
      undefined,
      now,
    );
    expect(prisma.classQuizEntry.create.mock.calls[0][0].data).toMatchObject({
      guestName: 'Grace Eze',
      guestEmail: 'grace@example.com',
      total: 2,
    });
    expect(started.entry).toMatchObject({
      state: 'started',
      token: expect.any(String),
    });
    expect(
      started.entry &&
        'questions' in started.entry &&
        started.entry.questions[0],
    ).not.toHaveProperty('correctIndex');

    prisma.classQuizEntry.findUnique.mockResolvedValue({ id: 'e1' });
    await expect(
      quizzes.start(
        'abc234',
        { name: 'Grace', email: 'grace@example.com' },
        undefined,
        now,
      ),
    ).rejects.toThrow('already been used');
  });

  it('won’t start a closed quiz', async () => {
    const { quizzes, prisma } = setup();
    prisma.classQuiz.findUnique.mockResolvedValue({
      ...quiz,
      status: 'CLOSED',
    });
    await expect(
      quizzes.start('abc234', {}, member, now),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('links guest entries to a member with the same verified email', async () => {
    const { quizzes, prisma } = setup();
    prisma.classQuizEntry.findMany
      .mockResolvedValueOnce([
        { id: 'g1', quizId: 'quiz1' },
        { id: 'g2', quizId: 'quiz2' },
      ])
      .mockResolvedValueOnce([{ quizId: 'quiz2' }]);
    await quizzes.linkGuestEntries(member);
    expect(prisma.classQuizEntry.findMany.mock.calls[0][0].where).toEqual({
      guestEmail: 'ada@example.com',
      userId: null,
    });
    // quiz2 already has an entry of theirs, so only quiz1's guest entry is linked.
    expect(prisma.classQuizEntry.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['g1'] }, userId: null },
      data: { userId: 'u1' },
    });

    prisma.classQuizEntry.findMany.mockClear();
    await quizzes.linkGuestEntries({ ...member, emailVerified: false });
    expect(prisma.classQuizEntry.findMany).not.toHaveBeenCalled();
  });

  it('marks a hand-in once and shows the right answers straight away', async () => {
    const entry = {
      id: 'e1',
      token: 't'.repeat(32),
      layout: buildLayout(questions, false),
      startedAt: now,
      submittedAt: null,
      total: 2,
    };
    const { quizzes, prisma } = setup(entry);
    const done = await quizzes.submit(
      'abc234',
      {
        token: entry.token,
        answers: [
          { questionId: 'q1', choice: 1 },
          { questionId: 'q2', choice: 1 },
        ],
      },
      new Date('2026-12-06T10:04:00Z'),
    );
    expect(done.entry).toMatchObject({
      state: 'submitted',
      score: 1,
      total: 2,
    });
    expect(done.entry.results[1]).toMatchObject({ correctIndex: 0, chosen: 1 });
    expect(prisma.classQuizEntry.updateMany.mock.calls[0][0].where).toEqual({
      id: 'e1',
      submittedAt: null,
    });

    prisma.classQuizEntry.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      quizzes.submit('abc234', { token: entry.token, answers: [] }, now),
    ).rejects.toThrow('already handed in');
  });

  it('refuses a hand-in after time is up', async () => {
    const { quizzes } = setup({
      id: 'e1',
      token: 't'.repeat(32),
      layout: buildLayout(questions, false),
      startedAt: now,
      submittedAt: null,
      total: 2,
    });
    await expect(
      quizzes.submit(
        'abc234',
        { token: 't'.repeat(32), answers: [] },
        new Date('2026-12-06T10:30:00Z'),
      ),
    ).rejects.toThrow('Time’s up');
  });
});
