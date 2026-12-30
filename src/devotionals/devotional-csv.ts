import { BadRequestException } from '@nestjs/common';

export const MAX_DEVOTIONAL_FILE_BYTES = 5 * 1024 * 1024;
/** A few years; far more than a real file has. */
const MAX_ROWS = 1500;
const MAX_ERRORS = 20;

const COLUMNS = {
  date: { field: 'date', required: true, max: 10 },
  title: { field: 'title', required: true, max: 300 },
  memory_verse: { field: 'memoryVerse', required: true, max: 200 },
  memory_verse_text: { field: 'memoryVerseText', required: true, max: 2000 },
  bible_reading: { field: 'bibleReading', required: true, max: 300 },
  message: { field: 'message', required: true, max: 20000 },
  point_heading: { field: 'pointHeading', required: false, max: 100 },
  point: { field: 'point', required: false, max: 3000 },
  bible_in_one_year: { field: 'bibleInOneYear', required: false, max: 300 },
  hymn: { field: 'hymn', required: false, max: 10000 },
} as const;
type Column = keyof typeof COLUMNS;

export type DevotionalRow = {
  date: string;
  title: string;
  memoryVerse: string;
  memoryVerseText: string;
  bibleReading: string;
  message: string;
  pointHeading: string | null;
  point: string | null;
  bibleInOneYear: string | null;
  hymn: string | null;
};

/** Cells of a CSV file; quoted cells may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (quoted)
    throw new BadRequestException(
      'The file ends inside a quoted cell. Export it as CSV again.',
    );
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** YYYY-MM-DD from that or DD/MM/YYYY (how Excel in the UK saves dates), if it is a real day. */
export function parseDate(value: string): string | null {
  const uk = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const iso = uk
    ? `${uk[3]}-${uk[2].padStart(2, '0')}-${uk[1].padStart(2, '0')}`
    : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === iso
    ? iso
    : null;
}

/** One paragraph per line, without stray spaces or blank lines. */
const tidy = (value: string) =>
  value
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

function decode(file: Buffer) {
  try {
    // Drops a byte order mark, which Excel adds.
    return new TextDecoder('utf-8', { fatal: true })
      .decode(file)
      .replace(/\r\n?/g, '\n');
  } catch {
    throw new BadRequestException(
      'The file is not UTF-8 text. In Excel, save it as “CSV UTF-8”.',
    );
  }
}

/** Reads a whole import file, or throws saying what to fix; never returns part of one. */
export function parseDevotionalFile(file: Buffer): DevotionalRow[] {
  const [header, ...lines] = parseCsv(decode(file));
  const names = (header ?? []).map((name) =>
    name.trim().toLowerCase().replace(/\s+/g, '_'),
  );
  const columns = Object.keys(COLUMNS) as Column[];
  const missing = columns.filter(
    (name) => COLUMNS[name].required && !names.includes(name),
  );
  if (missing.length)
    throw new BadRequestException(
      `The file is missing these columns: ${missing.join(', ')}`,
    );
  const unknown = names.filter((name) => name && !(name in COLUMNS));
  if (unknown.length)
    throw new BadRequestException(
      `The file has columns we don’t know: ${unknown.slice(0, 10).join(', ')}`,
    );
  if (new Set(names.filter(Boolean)).size !== names.filter(Boolean).length)
    throw new BadRequestException('The file has the same column twice');

  const errors: string[] = [];
  const seen = new Map<string, number>();
  const rows: DevotionalRow[] = [];
  lines.forEach((cells, index) => {
    if (cells.every((cell) => !cell.trim())) return;
    // As a spreadsheet numbers it: the header is row 1.
    const number = index + 2;
    const fail = (message: string) => errors.push(`Row ${number}: ${message}`);
    if (cells.slice(names.length).some((cell) => cell.trim()))
      fail('has more cells than there are columns');
    const row: Record<string, string | null> = {};
    for (const name of columns) {
      const { field, required, max } = COLUMNS[name];
      const position = names.indexOf(name);
      const value = tidy(position === -1 ? '' : (cells[position] ?? ''));
      if (required && !value) fail(`${name} is empty`);
      if (value.length > max) fail(`${name} is longer than ${max} characters`);
      if (/<\/?[a-z][^>]*>/i.test(value))
        fail(`${name} contains HTML; use plain text`);
      row[field] = value || null;
    }
    if (row.date) {
      const date = parseDate(row.date);
      const earlier = date && seen.get(date);
      if (!date) fail('date must be YYYY-MM-DD or DD/MM/YYYY');
      else if (earlier) fail(`has the same date as row ${earlier}`);
      else seen.set(date, number);
      row.date = date;
    }
    rows.push(row as DevotionalRow);
  });
  if (errors.length)
    throw new BadRequestException({
      message: 'Nothing was imported: some rows need fixing',
      errors: {
        file:
          errors.length > MAX_ERRORS
            ? [
                ...errors.slice(0, MAX_ERRORS),
                `And ${errors.length - MAX_ERRORS} more problems`,
              ]
            : errors,
      },
    });
  if (!rows.length)
    throw new BadRequestException('The file has no devotionals');
  if (rows.length > MAX_ROWS)
    throw new BadRequestException(
      `The file has more than ${MAX_ROWS} devotionals; import one year at a time`,
    );
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}
