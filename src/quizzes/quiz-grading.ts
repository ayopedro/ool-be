export type GradableQuestion = {
  id: string;
  correctIndex: number;
  options: string[];
  explanation: string | null;
};

/** Grades answers given in question order. Returns null if any answer is missing or out of range. */
export function gradeAnswers(questions: GradableQuestion[], answers: number[]) {
  if (answers.length !== questions.length) return null;
  if (
    questions.some(
      (question, index) =>
        !Number.isInteger(answers[index]) ||
        answers[index] < 0 ||
        answers[index] >= question.options.length,
    )
  )
    return null;
  const results = questions.map((question, index) => ({
    questionId: question.id,
    chosen: answers[index],
    correctIndex: question.correctIndex,
    correct: answers[index] === question.correctIndex,
    explanation: question.explanation,
  }));
  return {
    score: results.filter((result) => result.correct).length,
    total: questions.length,
    results,
  };
}

/** Problems with a set of questions an admin is about to save, or an empty list. */
export function questionProblems(
  questions: { prompt: string; options: string[]; correctIndex: number }[],
) {
  const problems: string[] = [];
  questions.forEach((question, index) => {
    const label = `Question ${index + 1}`;
    if (!question.prompt.trim()) problems.push(`${label} needs a question.`);
    const options = question.options.map((option) => option.trim());
    if (options.length < 2)
      problems.push(`${label} needs at least two answers.`);
    if (options.some((option) => !option))
      problems.push(`${label} has an empty answer.`);
    if (
      new Set(options.map((option) => option.toLowerCase())).size !==
      options.length
    )
      problems.push(`${label} has duplicate answers.`);
    if (
      !Number.isInteger(question.correctIndex) ||
      question.correctIndex < 0 ||
      question.correctIndex >= options.length
    )
      problems.push(`${label} needs a correct answer.`);
  });
  return problems;
}

/** Best score first, then the most recent. */
export function bestAttempt<
  T extends { score: number; total: number; createdAt: Date },
>(attempts: T[]) {
  return attempts.reduce<T | null>((best, attempt) => {
    if (!best) return attempt;
    const ratio = attempt.score / attempt.total;
    const bestRatio = best.score / best.total;
    return ratio > bestRatio ||
      (ratio === bestRatio && attempt.createdAt > best.createdAt)
      ? attempt
      : best;
  }, null);
}
