import { describe, expect, it } from 'vitest';
import { bestAttempt, gradeAnswers, questionProblems } from './quiz-grading';

const questions = [
  {
    id: 'a',
    options: ['Trust God', 'Give up'],
    correctIndex: 0,
    explanation: 'Faith trusts.',
  },
  {
    id: 'b',
    options: ['Pray', 'Hide', 'Wait'],
    correctIndex: 2,
    explanation: null,
  },
];

describe('quiz grading', () => {
  it('scores answers given in question order', () => {
    const result = gradeAnswers(questions, [0, 1]);
    expect(result?.score).toBe(1);
    expect(result?.total).toBe(2);
    expect(result?.results.map((item) => item.correct)).toEqual([true, false]);
    expect(result?.results[1]).toMatchObject({ chosen: 1, correctIndex: 2 });
  });

  it('rejects missing, extra or out-of-range answers', () => {
    expect(gradeAnswers(questions, [0])).toBeNull();
    expect(gradeAnswers(questions, [0, 1, 2])).toBeNull();
    expect(gradeAnswers(questions, [0, 3])).toBeNull();
    expect(gradeAnswers(questions, [-1, 0])).toBeNull();
    expect(gradeAnswers(questions, [0.5, 0])).toBeNull();
  });

  it('explains what is wrong with a question set', () => {
    expect(
      questionProblems([
        { prompt: 'Why?', options: ['A', 'B'], correctIndex: 1 },
      ]),
    ).toEqual([]);
    expect(
      questionProblems([{ prompt: ' ', options: ['A'], correctIndex: 3 }]),
    ).toEqual([
      'Question 1 needs a question.',
      'Question 1 needs at least two answers.',
      'Question 1 needs a correct answer.',
    ]);
    expect(
      questionProblems([
        { prompt: 'Q', options: ['Yes', 'yes ', ''], correctIndex: 0 },
      ]),
    ).toEqual([
      'Question 1 has an empty answer.',
      'Question 1 has duplicate answers.',
    ]);
  });

  it('picks the best attempt, preferring the latest on a tie', () => {
    const early = { score: 2, total: 2, createdAt: new Date('2026-01-01') };
    const late = { score: 2, total: 2, createdAt: new Date('2026-02-01') };
    const low = { score: 1, total: 2, createdAt: new Date('2026-03-01') };
    expect(bestAttempt([early, low, late])).toBe(late);
    expect(bestAttempt([])).toBeNull();
  });
});
