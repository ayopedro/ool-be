export interface HymnWriter {
  name: string;
  role: 'author' | 'translator';
  /** The year they died; null when unknown, or the words are old and anonymous. */
  died: number | null;
}

export interface HymnVerse {
  refrain: boolean;
  lines: string[];
}

/** Lower case, without accents or punctuation, so “o’er” is found by "oer". */
export function searchable(text: string) {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f'’‘]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
