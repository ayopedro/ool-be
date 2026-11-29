const DAY = 86_400_000;

/** Monday 00:00 UTC of the week containing `date`. */
export function weekStart(date: Date) {
  const day = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
  const weekday = (new Date(day).getUTCDay() + 6) % 7;
  return new Date(day - weekday * DAY);
}

/** Counts dates into the last `weeks` calendar weeks (oldest first), ending with the current week. */
export function weeklyCounts(dates: Date[], now: Date, weeks: number) {
  const current = weekStart(now).getTime();
  const starts = Array.from(
    { length: weeks },
    (_, index) => current - (weeks - 1 - index) * 7 * DAY,
  );
  const counts = starts.map(() => 0);
  for (const date of dates) {
    const index = starts.indexOf(weekStart(date).getTime());
    if (index >= 0) counts[index] += 1;
  }
  return starts.map((start, index) => ({
    weekStart: new Date(start).toISOString().slice(0, 10),
    count: counts[index],
  }));
}

export function daysAgo(now: Date, days: number) {
  return new Date(now.getTime() - days * DAY);
}
