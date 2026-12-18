import { addDays, ukNow } from '../common/uk-time';
import type { PrismaService } from '../database/prisma.service';

/** Days on the trivia panel's chart. */
export const TRIVIA_DAYS = 14;

type Prisma = Pick<
  PrismaService,
  'triviaAnswer' | 'triviaDay' | 'triviaQuestion'
>;

/**
 * How the church is playing Bible trivia: today's question and how it's going, players this
 * week against last, answers each day for the last fortnight, and how many questions are left
 * before they start repeating.
 */
export async function triviaOverview(prisma: Prisma, now: Date) {
  const today = ukNow(now).date;
  const first = addDays(today, -(TRIVIA_DAYS - 1));
  const lastWeekStart = addDays(today, -13);
  const thisWeekStart = addDays(today, -6);
  const [day, byDay, players, questionsLeft, activeQuestions] =
    await Promise.all([
      prisma.triviaDay.findUnique({
        where: { date: today },
        select: { question: { select: { question: true, reference: true } } },
      }),
      prisma.triviaAnswer.groupBy({
        by: ['date', 'correct'],
        where: { date: { gte: first } },
        _count: { _all: true },
      }),
      prisma.triviaAnswer.findMany({
        where: { date: { gte: lastWeekStart } },
        distinct: ['userId', 'date'],
        select: { userId: true, date: true },
      }),
      prisma.triviaQuestion.count({
        where: { active: true, days: { none: {} } },
      }),
      prisma.triviaQuestion.count({ where: { active: true } }),
    ]);

  const daily = Array.from({ length: TRIVIA_DAYS }, (_, index) => {
    const date = addDays(first, index);
    const rows = byDay.filter((row) => row.date === date);
    const count = (correct: boolean) =>
      rows.find((row) => row.correct === correct)?._count._all ?? 0;
    return { date, answered: count(true) + count(false), correct: count(true) };
  });
  const playersBetween = (from: string, to: string) =>
    new Set(
      players
        .filter((row) => row.date >= from && row.date <= to)
        .map((row) => row.userId),
    ).size;
  const todayRow = daily[daily.length - 1];

  return {
    /** Null until someone opens today's trivia, which picks the question. */
    question: day
      ? { text: day.question.question, reference: day.question.reference }
      : null,
    answeredToday: todayRow.answered,
    correctToday: todayRow.correct,
    playersThisWeek: playersBetween(thisWeekStart, today),
    playersLastWeek: playersBetween(lastWeekStart, addDays(thisWeekStart, -1)),
    daily,
    /** Active questions never asked yet. At zero, the oldest are asked again. */
    questionsLeft,
    activeQuestions,
  };
}
