import { describe, expect, it } from 'vitest';
import { parsePassageHtml, passagePlainText } from './passage-format';

// Trimmed from real YouVersion responses (AMP John 3:16-17, NIV Matthew 5).
const john =
  '<div><div class="p"><span class="yv-v" v="16"></span><span class="yv-vlbl">16</span> <span class="wj">“For God so</span> [greatly] <span class="wj">loved <span class="it">and</span> dearly prized the world.</span> <span class="yv-v" v="17"></span><span class="yv-vlbl">17</span><span class="wj">For God did not send the Son.</span> </div></div>';
const matthew =
  '<div><div class="s1">The Beatitudes</div><div class="p"><span class="yv-v" v="1"></span><span class="yv-vlbl">1</span>Now when Jesus saw the crowds, he went up. <span class="yv-v" v="2"></span><span class="yv-vlbl">2</span>And he began to teach them.</div><div class="m">He said:</div><div class="q1"><span class="yv-v" v="3"></span><span class="yv-vlbl">3</span> <span class="wj">“Blessed are the poor in spirit,</span></div><div class="q2"><span class="wj">for theirs is the kingdom of heaven.</span></div></div>';

describe('parsePassageHtml', () => {
  it('keeps verse numbers, words of Jesus and italics, and drops verse labels', () => {
    const [block] = parsePassageHtml(john);
    expect(block).toMatchObject({ kind: 'paragraph', style: 'p' });
    if (block.kind !== 'paragraph') throw new Error('expected a paragraph');
    expect(block.segments[0]).toEqual({ text: '', verse: '16' });
    expect(block.segments[1]).toEqual({ text: '“For God so', wj: true });
    expect(block.segments.find((segment) => segment.em)).toEqual({
      text: 'and',
      wj: true,
      em: true,
    });
    expect(
      block.segments
        .filter((segment) => segment.verse)
        .map((segment) => segment.verse),
    ).toEqual(['16', '17']);
    expect(JSON.stringify(block)).not.toContain('"16 ');
  });

  it('separates headings, paragraphs and poetry lines', () => {
    const blocks = parsePassageHtml(matthew);
    expect(
      blocks.map((block) =>
        block.kind === 'heading' ? `h:${block.text}` : block.style,
      ),
    ).toEqual(['h:The Beatitudes', 'p', 'm', 'q1', 'q2']);
  });

  it('decodes entities and skips footnotes', () => {
    const [block] = parsePassageHtml(
      '<div class="p"><span class="yv-v" v="1"></span>Tom &amp; Jerry&#8217;s<span class="yv-n">note text</span> end</div>',
    );
    expect(passagePlainText([block])).toBe('Tom & Jerry’s end');
  });

  it('produces plain text without verse numbers', () => {
    expect(passagePlainText(parsePassageHtml(matthew))).toBe(
      'Now when Jesus saw the crowds, he went up. And he began to teach them.\nHe said:\n“Blessed are the poor in spirit,\nfor theirs is the kingdom of heaven.',
    );
  });
});
