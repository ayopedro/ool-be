import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readHymns } from '../../prisma/hymn-seed';

const folder = join(__dirname, '../../prisma/data/hymns');
const numbersIn = (file: string) =>
  new Set(
    readFileSync(join(folder, file), 'utf8')
      .trim()
      .split('\n')
      .slice(1)
      .map((row) => Number(row.split(',', 1)[0])),
  );

describe('the hymn file', () => {
  const hymns = readHymns();

  it('accounts for every number in the book exactly once', () => {
    const numbers = hymns.map((hymn) => hymn.number);
    const all = [...numbers, ...numbersIn('left-out.csv')];
    expect(all.sort((a, b) => a - b)).toEqual(
      Array.from({ length: 1200 }, (_, index) => index + 1),
    );
  });

  it('only has writers who died more than 70 years ago, each with evidence', () => {
    const evidence = numbersIn('evidence.csv');
    for (const { number, writers } of hymns) {
      expect(writers.length, `${number} has a writer`).toBeGreaterThan(0);
      expect(evidence.has(number), `${number} has evidence`).toBe(true);
      for (const { died } of writers)
        expect(died ?? 0, `${number}`).toBeLessThan(1956);
    }
  });

  it('has clean text in every verse', () => {
    for (const { number, title, section, verses } of hymns) {
      expect(title.trim() && section.trim(), `${number}`).toBeTruthy();
      expect(verses.length, `${number}`).toBeGreaterThan(0);
      for (const { lines } of verses) {
        expect(lines.length, `${number}`).toBeGreaterThan(0);
        for (const line of lines)
          expect(line, `${number}`).toMatch(/^[\p{L}\s’‘“”,.;:!?—()-]+$/u);
      }
    }
  });
});
