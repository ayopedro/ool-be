/** Pure helpers for standalone quizzes: each person's order, grading and timing. */

export type QuizQuestionRow = {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
};

/** The order one person sees: question by question, the original indexes of its options. */
export type Layout = { questionId: string; options: number[] }[];

/** An answer as stored: `choice` is the original option index, or null if left blank. */
export type StoredAnswer = { questionId: string; choice: number | null };

/** Minutes of grace for answers sent just after the time limit or the quiz closing. */
export const GRACE_MS = 2 * 60 * 1000;

function shuffle<T>(items: T[], random: () => number) {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

export function buildLayout(
  questions: QuizQuestionRow[],
  mix: boolean,
  random: () => number = Math.random,
): Layout {
  const ordered = mix ? shuffle(questions, random) : questions;
  return ordered.map((question) => {
    const indexes = question.options.map((_, index) => index);
    return {
      questionId: question.id,
      options: mix ? shuffle(indexes, random) : indexes,
    };
  });
}

export function readLayout(value: unknown): Layout {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Layout[number] =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Layout[number]).questionId === 'string' &&
      Array.isArray((item as Layout[number]).options),
  );
}

export function readAnswers(value: unknown): StoredAnswer[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is StoredAnswer =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as StoredAnswer).questionId === 'string',
  );
}

/** The questions in this person's order, without the answers. */
export function displayQuestions(questions: QuizQuestionRow[], layout: Layout) {
  const byId = new Map(questions.map((question) => [question.id, question]));
  return layout.flatMap((slot) => {
    const question = byId.get(slot.questionId);
    if (!question) return [];
    return [
      {
        id: question.id,
        prompt: question.prompt,
        options: slot.options.map((index) => question.options[index]),
      },
    ];
  });
}

/**
 * Turns answers given in display positions into original option indexes. Questions left out
 * are recorded as blank; unknown questions or positions are refused.
 */
export function storeAnswers(
  layout: Layout,
  answers: { questionId: string; choice: number }[],
): StoredAnswer[] | null {
  const given = new Map(
    answers.map((answer) => [answer.questionId, answer.choice]),
  );
  if (
    answers.some(
      (answer) => !layout.some((slot) => slot.questionId === answer.questionId),
    )
  )
    return null;
  const stored: StoredAnswer[] = [];
  for (const slot of layout) {
    const position = given.get(slot.questionId);
    if (position === undefined) {
      stored.push({ questionId: slot.questionId, choice: null });
      continue;
    }
    if (
      !Number.isInteger(position) ||
      position < 0 ||
      position >= slot.options.length
    )
      return null;
    stored.push({
      questionId: slot.questionId,
      choice: slot.options[position],
    });
  }
  return stored;
}

/** The score, and each question in this person's order with what they chose and what was right. */
export function gradeEntry(
  questions: QuizQuestionRow[],
  layout: Layout,
  answers: StoredAnswer[],
) {
  const byId = new Map(questions.map((question) => [question.id, question]));
  const chosen = new Map(
    answers.map((answer) => [answer.questionId, answer.choice]),
  );
  const results = layout.flatMap((slot) => {
    const question = byId.get(slot.questionId);
    if (!question) return [];
    const choice = chosen.get(slot.questionId) ?? null;
    return [
      {
        questionId: question.id,
        prompt: question.prompt,
        options: slot.options.map((index) => question.options[index]),
        chosen: choice === null ? null : slot.options.indexOf(choice),
        correctIndex: slot.options.indexOf(question.correctIndex),
        correct: choice === question.correctIndex,
        explanation: question.explanation,
      },
    ];
  });
  return {
    score: results.filter((result) => result.correct).length,
    total: results.length,
    results,
  };
}

/** Open for new starts: opened by the teacher and not past its closing time. */
export function isOpen(
  quiz: { status: string; closesAt: Date | null },
  now = new Date(),
) {
  return (
    quiz.status === 'OPEN' &&
    (!quiz.closesAt || quiz.closesAt.getTime() > now.getTime())
  );
}

/** When this person's time runs out: their time limit, or the quiz closing, whichever is first. */
export function deadline(
  quiz: { timeLimitMinutes: number | null; closesAt: Date | null },
  startedAt: Date,
) {
  const limit = quiz.timeLimitMinutes
    ? startedAt.getTime() + quiz.timeLimitMinutes * 60 * 1000
    : null;
  const close = quiz.closesAt?.getTime() ?? null;
  const times = [limit, close].filter((time): time is number => time !== null);
  return times.length ? new Date(Math.min(...times)) : null;
}

/** Whether answers can still be accepted, allowing a little grace for slow connections. */
export function canSubmit(
  quiz: {
    status: string;
    closesAt: Date | null;
    closedAt: Date | null;
    timeLimitMinutes: number | null;
  },
  startedAt: Date,
  now = new Date(),
) {
  const time = now.getTime();
  if (quiz.status === 'DRAFT') return false;
  if (
    quiz.status === 'CLOSED' &&
    (!quiz.closedAt || time > quiz.closedAt.getTime() + GRACE_MS)
  )
    return false;
  const due = deadline(quiz, startedAt);
  return !due || time <= due.getTime() + GRACE_MS;
}
