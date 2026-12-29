import { describe, expect, it } from 'vitest';
import { PASSAGE_ID_PATTERN } from './bible-dates';
import { linkReferences } from './bible-references';

const ids = (text: string, prose = false) =>
  linkReferences(text, { prose })
    .filter((segment) => segment.passageId)
    .map((segment) => segment.passageId);

describe('linkReferences', () => {
  it.each([
    ['John 3:16', ['JHN.3.16']],
    ['1 John 4:19', ['1JN.4.19']],
    ['1John 4:19', ['1JN.4.19']],
    ['Genesis 41:47- 49', ['GEN.41.47-49']],
    ['Romans  13:12–14', ['ROM.13.12-14']],
    ['Ps. 23:1', ['PSA.23.1']],
    ['Philemon 4-7', ['PHM.1.4-7']],
    ['Jude 1', ['JUD.1']],
    ['Philippians 2:4', ['PHP.2.4']],
    ['Revelation 15-17', ['REV.15']],
    ['Luke 7:1-30 Judges 1-2', ['LUK.7.1-30', 'JDG.1']],
    ['Luke 7:1-30 1 Samuel 2', ['LUK.7.1-30', '1SA.2']],
    ['Genesis 3-1 Samuel 2', ['GEN.3', '1SA.2']],
    ['Song of Solomon 2:1', ['SNG.2.1']],
    ['John 3:16-4:2', ['JHN.3']],
    ['John 3:16-3', ['JHN.3.16']],
  ])('reads %s', (text, expected) => {
    expect(ids(text)).toEqual(expected);
    for (const id of expected) expect(id).toMatch(PASSAGE_ID_PATTERN);
  });

  it('ignores chapters that do not exist and words that only look like books', () => {
    expect(ids('John 22:1, Hezekiah 3:1, Remark 2:3, John 0:1')).toEqual([]);
  });

  it('needs a verse in running text', () => {
    expect(ids('He acts 3 times. See Mark 2:5.', true)).toEqual(['MRK.2.5']);
  });

  it('keeps the text whole', () => {
    const text = 'Read (Isaiah 55:11), then Psalm 1:1-3; and rest.';
    const segments = linkReferences(text, { prose: true });
    expect(segments.map((segment) => segment.text).join('')).toBe(text);
    expect(segments).toHaveLength(5);
  });
});
