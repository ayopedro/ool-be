/** Matches YouVersion passage ids: a verse (JHN.3.16), verse range (JHN.3.16-18), chapter (JHN.3) or book intro (GEN.INTRO). */
export const PASSAGE_ID_PATTERN =
  /^[1-4A-Z][A-Z0-9]{2}\.(?:INTRO|[1-9]\d{0,2}(?:\.[1-9]\d{0,2}(?:-[1-9]\d{0,2})?)?)$/;

/** The calendar date and day of the year (1-366) in `timeZone`. */
export function dayInTimeZone(now: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const year = Number(parts.year);
  const month = Number(parts.month);
  const date = Number(parts.day);
  const dayOfYear =
    (Date.UTC(year, month - 1, date) - Date.UTC(year, 0, 1)) / 86_400_000 + 1;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    dayOfYear,
  };
}
