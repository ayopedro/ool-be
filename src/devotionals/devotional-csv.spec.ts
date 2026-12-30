import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseDate, parseDevotionalFile } from './devotional-csv';

const HEADER =
  'date,title,memory_verse,memory_verse_text,bible_reading,message';
const row = (date: string, title = 'Sample') =>
  `${date},${title},John 3:16,Sample verse,John 3:1-5,Sample message`;
const parse = (...lines: string[]) =>
  parseDevotionalFile(Buffer.from(lines.join('\n')));
const problems = (...lines: string[]) => {
  try {
    parse(...lines);
  } catch (error) {
    const { message, errors } = (
      error as BadRequestException
    ).getResponse() as { message: string; errors?: { file: string[] } };
    return errors?.file ?? message;
  }
  throw new Error('Expected the file to be rejected');
};

describe('parseDevotionalFile', () => {
  it('reads an Excel export with quoted paragraphs and UK dates, in date order', () => {
    const rows = parseDevotionalFile(
      Buffer.from(
        `\ufeff${HEADER},Point\r\n` +
          '02/01/2027,"Second, day",John 1:1,Verse,John 1,"One ""quoted"".\r\n\r\n  Two  words. ",Do it\r\n' +
          `${row('2027-01-01')},\r\n,,,,,,\r\n`,
      ),
    );
    expect(rows.map((item) => item.date)).toEqual(['2027-01-01', '2027-01-02']);
    expect(rows[1]).toMatchObject({
      title: 'Second, day',
      message: 'One "quoted".\nTwo words.',
      point: 'Do it',
      hymn: null,
    });
    expect(rows[0].point).toBeNull();
  });

  it('names every row to fix', () => {
    expect(
      problems(
        HEADER,
        row('31/02/2027'),
        row('2027-01-01'),
        row('01/01/2027'),
        row('2027-01-03', '<b>Bold</b>'),
        row('2027-01-04', ''),
      ),
    ).toEqual([
      'Row 2: date must be YYYY-MM-DD or DD/MM/YYYY',
      'Row 4: has the same date as row 3',
      'Row 5: title contains HTML; use plain text',
      'Row 6: title is empty',
    ]);
  });

  it('rejects files that are not what it expects', () => {
    expect(problems('date,title')).toMatch(/missing these columns/);
    expect(problems(`${HEADER},notes`)).toMatch(/don’t know: notes/);
    expect(problems(`${HEADER},title`)).toMatch(/same column twice/);
    expect(problems(HEADER)).toMatch(/no devotionals/);
    expect(problems(HEADER, '2027-01-01,"open')).toMatch(/quoted cell/);
    expect(() => parseDevotionalFile(Buffer.from([0x92, 0x20]))).toThrow(
      /UTF-8/,
    );
  });

  it('only accepts real days', () => {
    expect(parseDate('29/2/2028')).toBe('2028-02-29');
    expect(parseDate('2027-02-29')).toBeNull();
    expect(parseDate('01/13/2027')).toBeNull();
  });
});
