/** One run of text. `verse` marks where a verse starts; `wj` is words of Jesus; `em` is italic. */
export type PassageSegment = {
  text: string;
  verse?: string;
  wj?: true;
  em?: true;
};
export type PassageBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; style: string; segments: PassageSegment[] };

const HEADING = /^(s\d?|ms\d?|mr|r|d|sp|cl)$/;
const PARAGRAPH_STYLES = new Set([
  'p',
  'm',
  'pi',
  'pi1',
  'pi2',
  'q',
  'q1',
  'q2',
  'q3',
  'qr',
  'qc',
  'pc',
  'nb',
  'li',
  'li1',
  'li2',
]);
// `v` is API.Bible's verse number label; the number comes from its data-number.
const SKIP = /^(yv-n|f|fe|x|note|yv-vlbl|v)$/;
const ITALIC = /^(it|tl|add|nd|sc|qs)$/;

function decode(text: string) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/**
 * Turns YouVersion passage HTML into plain data the client can render without injecting HTML.
 * Unknown markup degrades to plain text in a paragraph.
 */
export function parsePassageHtml(html: string): PassageBlock[] {
  const blocks: PassageBlock[] = [];
  const stack: { tag: string; classes: string[]; block: boolean }[] = [];
  let current: Extract<PassageBlock, { kind: 'paragraph' }> | null = null;
  let heading: { text: string } | null = null;
  let pendingVerse: string | undefined;

  const has = (pattern: RegExp) =>
    stack.some((entry) => entry.classes.some((name) => pattern.test(name)));
  const closeParagraph = () => {
    if (current) {
      const segments = current.segments.filter(
        (segment) => segment.text.trim() || segment.verse,
      );
      if (segments.length) {
        segments[0] = {
          ...segments[0],
          text: segments[0].text.replace(/^\s+/, ''),
        };
        blocks.push({ ...current, segments });
      }
    }
    current = null;
  };

  const tokens = html.match(/<[^>]+>|[^<]+/g) ?? [];
  for (const token of tokens) {
    if (token.startsWith('</')) {
      const entry = stack.pop();
      if (entry?.block) {
        if (heading) {
          const text = heading.text.replace(/\s+/g, ' ').trim();
          if (text) blocks.push({ kind: 'heading', text });
          heading = null;
        } else closeParagraph();
      }
      continue;
    }
    if (token.startsWith('<')) {
      const tag = /^<\s*([a-z0-9]+)/i.exec(token)?.[1]?.toLowerCase() ?? '';
      const classes = (/class\s*=\s*"([^"]*)"/i.exec(token)?.[1] ?? '')
        .split(/\s+/)
        .filter(Boolean);
      if (token.endsWith('/>') || tag === 'br') continue;
      const verse = classes.includes('yv-v')
        ? /\sv\s*=\s*"([^"]+)"/i.exec(token)?.[1]
        : classes.includes('v')
          ? /\sdata-number\s*=\s*"([^"]+)"/i.exec(token)?.[1]
          : undefined;
      if (verse) pendingVerse = verse;
      const isHeadingTag = /^h[1-6]$/.test(tag);
      const isBlock = tag === 'div' || tag === 'p' || isHeadingTag;
      const style =
        classes.find(
          (name) => HEADING.test(name) || PARAGRAPH_STYLES.has(name),
        ) ?? (isHeadingTag ? 's' : undefined);
      if (isBlock && style) {
        closeParagraph();
        if (HEADING.test(style)) heading = { text: '' };
        else current = { kind: 'paragraph', style, segments: [] };
      }
      stack.push({ tag, classes, block: isBlock && Boolean(style) });
      continue;
    }
    if (has(SKIP)) continue;
    const text = decode(token);
    if (heading) {
      heading.text += text;
      continue;
    }
    if (!current) {
      if (!text.trim()) continue;
      current = { kind: 'paragraph', style: 'p', segments: [] };
    }
    const segment: PassageSegment = { text };
    if (pendingVerse) {
      segment.verse = pendingVerse;
      pendingVerse = undefined;
    }
    if (has(/^wj$/)) segment.wj = true;
    if (has(ITALIC)) segment.em = true;
    const last = current.segments.at(-1);
    // A space between two differently styled runs belongs to the one before, not to nothing.
    const spaceOnly = !segment.verse && !segment.text.trim();
    if (
      last &&
      !segment.verse &&
      (spaceOnly || (last.wj === segment.wj && last.em === segment.em))
    )
      last.text += segment.text;
    else current.segments.push(segment);
  }
  closeParagraph();
  return blocks;
}

/** Plain text of a passage: paragraphs on separate lines, without verse numbers or headings. */
export function passagePlainText(blocks: PassageBlock[]) {
  return blocks
    .filter(
      (block): block is Extract<PassageBlock, { kind: 'paragraph' }> =>
        block.kind === 'paragraph',
    )
    .map((block) =>
      block.segments
        .map((segment) => segment.text)
        .join('')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('\n');
}

/**
 * Turns the ESV API's passage HTML into the markup parsePassageHtml reads: verse numbers become
 * verse markers, words of Christ become `wj`, and footnotes, audio links and the passage title go.
 */
export function esvToPassageHtml(html: string): string {
  return (
    html
      // The footnote list at the end, and the passage title with its audio link.
      .replace(/<div class="footnotes[\s\S]*$/i, '')
      .replace(/<h2[^>]*>[\s\S]*?<\/h2>/gi, '')
      .replace(/<sup class="footnote[\s\S]*?<\/sup>/gi, '')
      .replace(/<small class="audio[\s\S]*?<\/small>/gi, '')
      // "(ESV)" at the end: the version's copyright is shown separately.
      .replace(/<p>\s*\(<a[^>]*class="copyright"[\s\S]*?<\/p>/gi, '')
      .replace(
        /<b class="(?:verse|chapter)-num[^"]*"[^>]*>\s*(?:\d+:)?(\d+)(?:&nbsp;|\s)*<\/b>/gi,
        '<span class="v" data-number="$1"></span>',
      )
      .replace(/<span class="woc">/gi, '<span class="wj">')
      .replace(/<h([3-6])[^>]*>/gi, '<h$1 class="s1">')
      // Poetry keeps its indent; every other paragraph is plain.
      .replace(/<p(?:\s[^>]*)?>/gi, (tag) =>
        /class="[^"]*(?:block-indent|line)/i.test(tag)
          ? '<p class="q1">'
          : '<p class="p">',
      )
  );
}
