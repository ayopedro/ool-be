/** USFM code, number of chapters, and the names a reference may use. */
const BOOKS: [code: string, chapters: number, ...names: string[]][] = [
  ['GEN', 50, 'Genesis', 'Gen'],
  ['EXO', 40, 'Exodus', 'Exod', 'Exo'],
  ['LEV', 27, 'Leviticus', 'Lev'],
  ['NUM', 36, 'Numbers', 'Num'],
  ['DEU', 34, 'Deuteronomy', 'Deut'],
  ['JOS', 24, 'Joshua', 'Josh'],
  ['JDG', 21, 'Judges', 'Judg'],
  ['RUT', 4, 'Ruth'],
  ['1SA', 31, '1 Samuel', '1 Sam'],
  ['2SA', 24, '2 Samuel', '2 Sam'],
  ['1KI', 22, '1 Kings', '1 Kgs'],
  ['2KI', 25, '2 Kings', '2 Kgs'],
  ['1CH', 29, '1 Chronicles', '1 Chron', '1 Chr'],
  ['2CH', 36, '2 Chronicles', '2 Chron', '2 Chr'],
  ['EZR', 10, 'Ezra'],
  ['NEH', 13, 'Nehemiah', 'Neh'],
  ['EST', 10, 'Esther', 'Esth'],
  ['JOB', 42, 'Job'],
  ['PSA', 150, 'Psalms', 'Psalm', 'Psa', 'Ps'],
  ['PRO', 31, 'Proverbs', 'Prov'],
  ['ECC', 12, 'Ecclesiastes', 'Eccles', 'Eccl'],
  [
    'SNG',
    8,
    'Song of Solomon',
    'Song of Songs',
    'Songs of Solomon',
    'Song of Sol',
  ],
  ['ISA', 66, 'Isaiah', 'Isa'],
  ['JER', 52, 'Jeremiah', 'Jer'],
  ['LAM', 5, 'Lamentations', 'Lam'],
  ['EZK', 48, 'Ezekiel', 'Ezek'],
  ['DAN', 12, 'Daniel', 'Dan'],
  ['HOS', 14, 'Hosea', 'Hos'],
  ['JOL', 3, 'Joel'],
  ['AMO', 9, 'Amos'],
  ['OBA', 1, 'Obadiah', 'Obad'],
  ['JON', 4, 'Jonah'],
  ['MIC', 7, 'Micah', 'Mic'],
  ['NAM', 3, 'Nahum', 'Nah'],
  ['HAB', 3, 'Habakkuk', 'Hab'],
  ['ZEP', 3, 'Zephaniah', 'Zeph'],
  ['HAG', 2, 'Haggai', 'Hag'],
  ['ZEC', 14, 'Zechariah', 'Zech'],
  ['MAL', 4, 'Malachi', 'Mal'],
  ['MAT', 28, 'Matthew', 'Matt'],
  ['MRK', 16, 'Mark'],
  ['LUK', 24, 'Luke'],
  ['JHN', 21, 'John'],
  ['ACT', 28, 'Acts of the Apostles', 'Acts'],
  ['ROM', 16, 'Romans', 'Rom'],
  ['1CO', 16, '1 Corinthians', '1 Cor'],
  ['2CO', 13, '2 Corinthians', '2 Cor'],
  ['GAL', 6, 'Galatians', 'Gal'],
  ['EPH', 6, 'Ephesians', 'Eph'],
  ['PHP', 4, 'Philippians', 'Phil'],
  ['COL', 4, 'Colossians', 'Col'],
  ['1TH', 5, '1 Thessalonians', '1 Thess'],
  ['2TH', 3, '2 Thessalonians', '2 Thess'],
  ['1TI', 6, '1 Timothy', '1 Tim'],
  ['2TI', 4, '2 Timothy', '2 Tim'],
  ['TIT', 3, 'Titus'],
  ['PHM', 1, 'Philemon', 'Philem'],
  ['HEB', 13, 'Hebrews', 'Heb'],
  ['JAS', 5, 'James', 'Jas'],
  ['1PE', 5, '1 Peter', '1 Pet'],
  ['2PE', 3, '2 Peter', '2 Pet'],
  ['1JN', 5, '1 John'],
  ['2JN', 1, '2 John'],
  ['3JN', 1, '3 John'],
  ['JUD', 1, 'Jude'],
  ['REV', 22, 'Revelation', 'Revelations', 'Rev'],
];

/** The 66 books in order: USFM code, name and number of chapters. */
export const BIBLE_BOOKS = BOOKS.map(([code, chapters, name], index) => ({
  code,
  name,
  chapters,
  canon: index < 39 ? ('old_testament' as const) : ('new_testament' as const),
}));

const byName = new Map(
  BOOKS.flatMap(([code, chapters, ...names]) =>
    names.map((name) => [name.toLowerCase(), { code, chapters }] as const),
  ),
);

// Longest first, so "Philemon" is not read as "Phil".
const names = [...byName.keys()]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/ /g, '\\s*'))
  .join('|');
const DASH = '\\s*[-–—]\\s*';
/** Book, chapter, then either ":verse" with an optional end, or a range of chapters. */
const REFERENCE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${names})\\.?\\s*(\\d{1,3})(?!\\d)` +
    `(?:\\s*:\\s*(\\d{1,3})(?!\\d)(?:${DASH}(?:(\\d{1,3})\\s*:\\s*)?(\\d{1,3})(?![\\d:]))?` +
    `|${DASH}(\\d{1,3})(?![\\d:]|\\s*\\p{L}))?`,
  'giu',
);

export type ReferenceSegment = { text: string; passageId?: string };

function passageId(match: RegExpMatchArray, proseOnly: boolean) {
  const [, name, chapterText, verse, endChapter, endVerse, chapterEnd] = match;
  const book = byName.get(
    name
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/^(\d)(?=\S)(?! )/, '$1 '),
  );
  const chapter = Number(chapterText);
  if (!book || chapter < 1) return undefined;
  if (!verse) {
    // "Acts 3 times" is not a reference; in running text only chapter:verse is.
    if (proseOnly) return undefined;
    // Books with one chapter are cited by verse: Jude 5-7.
    if (book.chapters === 1 && chapter > 1)
      return `${book.code}.1.${chapter}${Number(chapterEnd) > chapter ? `-${Number(chapterEnd)}` : ''}`;
    return chapter <= book.chapters ? `${book.code}.${chapter}` : undefined;
  }
  if (chapter > book.chapters || Number(verse) < 1) return undefined;
  // The reader shows one chapter at a time, so open the chapter it starts in.
  if (endChapter) return `${book.code}.${chapter}`;
  const start = `${book.code}.${chapter}.${Number(verse)}`;
  return Number(endVerse) > Number(verse)
    ? `${start}-${Number(endVerse)}`
    : start;
}

/**
 * Splits text at its Bible references, giving each the passage id that
 * GET /bible/passages/:passageId reads. Joining the segments gives the text back.
 * With `prose`, only references with a verse count.
 */
export function linkReferences(
  text: string,
  { prose = false } = {},
): ReferenceSegment[] {
  const segments: ReferenceSegment[] = [];
  let end = 0;
  for (const match of text.matchAll(REFERENCE)) {
    const id = passageId(match, prose);
    if (!id) continue;
    if (match.index > end)
      segments.push({ text: text.slice(end, match.index) });
    segments.push({ text: match[0], passageId: id });
    end = match.index + match[0].length;
  }
  if (end < text.length) segments.push({ text: text.slice(end) });
  return segments;
}
