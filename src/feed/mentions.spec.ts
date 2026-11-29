import { describe, expect, it } from 'vitest';
import {
  MAX_MENTIONS,
  mentionedMemberIds,
  withoutMentionMarkup,
} from './mentions';

const id = (n: number) =>
  `0d9f2c3e-1111-4a5b-8c9d-${String(n).padStart(12, '0')}`;

describe('mentions', () => {
  it('finds each mentioned member once, in order', () => {
    const text = `Happy birthday @[Ada Bello](${id(1)})! Thanks @[Tobi](${id(2)}) and @[Ada Bello](${id(1).toUpperCase()})`;
    expect(mentionedMemberIds(text)).toEqual([id(1), id(2)]);
  });

  it('ignores plain @names and malformed markup', () => {
    expect(
      mentionedMemberIds('Hi @Ada and @[Tobi](not-an-id) and @[](x)'),
    ).toEqual([]);
  });

  it('caps the number of people notified', () => {
    const text = Array.from(
      { length: MAX_MENTIONS + 3 },
      (_, n) => `@[P${n}](${id(n)})`,
    ).join(' ');
    expect(mentionedMemberIds(text)).toHaveLength(MAX_MENTIONS);
  });

  it('turns markup into readable names', () => {
    expect(withoutMentionMarkup(`Well done @[Grace Eze](${id(3)})!`)).toBe(
      'Well done @Grace Eze!',
    );
  });
});
