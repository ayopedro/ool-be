import { BadRequestException } from '@nestjs/common';

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as JsonRecord;
}

function invalid(): never {
  throw new BadRequestException(
    'Newsletter contains unsupported or invalid content',
  );
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char]!,
  );
}

function safeHref(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) invalid();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid();
  }
  if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) invalid();
  return value;
}

export function renderNewsletter(value: unknown): {
  html: string;
  text: string;
} {
  if (!Array.isArray(value) || !value.length || value.length > 1000) invalid();
  const html: string[] = [];
  const text: string[] = [];
  let currentList: 'ul' | 'ol' | undefined;
  let totalLength = 0;
  for (const rawBlock of value) {
    const block = record(rawBlock);
    if (block._type !== 'block' || !Array.isArray(block.children)) invalid();
    const style = block.style ?? 'normal';
    const tags: Record<string, string> = {
      normal: 'p',
      h2: 'h2',
      h3: 'h3',
      blockquote: 'blockquote',
    };
    if (typeof style !== 'string' || !Object.hasOwn(tags, style)) invalid();
    if (block.level !== undefined && block.level !== 1) invalid();
    let list: 'ul' | 'ol' | undefined;
    if (block.listItem !== undefined) {
      if (block.listItem !== 'bullet' && block.listItem !== 'number') invalid();
      if (style !== 'normal') invalid();
      list = block.listItem === 'bullet' ? 'ul' : 'ol';
    } else if (block.level !== undefined) invalid();
    if (currentList !== list) {
      if (currentList) html.push(`</${currentList}>`);
      if (list) html.push(`<${list}>`);
      currentList = list;
    }

    const defs = new Map<string, string>();
    if (block.markDefs !== undefined) {
      if (!Array.isArray(block.markDefs)) invalid();
      for (const rawDef of block.markDefs) {
        const def = record(rawDef);
        if (
          def._type !== 'link' ||
          typeof def._key !== 'string' ||
          defs.has(def._key) ||
          ['strong', 'em'].includes(def._key)
        )
          invalid();
        defs.set(def._key, safeHref(def.href));
      }
    }
    let blockHtml = '';
    let blockText = '';
    for (const rawSpan of block.children) {
      const span = record(rawSpan);
      if (span._type !== 'span' || typeof span.text !== 'string') invalid();
      totalLength += span.text.length;
      if (totalLength > 50000) invalid();
      let rendered = escapeHtml(span.text).replace(/\n/g, '<br>');
      let plain = span.text;
      if (span.marks !== undefined) {
        if (!Array.isArray(span.marks)) invalid();
        const seen = new Set<string>();
        for (const mark of span.marks) {
          if (typeof mark !== 'string' || seen.has(mark)) invalid();
          seen.add(mark);
          if (mark === 'strong' || mark === 'em') {
            rendered = `<${mark}>${rendered}</${mark}>`;
          } else {
            const href = defs.get(mark);
            if (!href) invalid();
            rendered = `<a href="${escapeHtml(href)}">${rendered}</a>`;
            plain += ` (${href})`;
          }
        }
      }
      blockHtml += rendered;
      blockText += plain;
    }
    const tag = list ? 'li' : tags[style];
    html.push(`<${tag}>${blockHtml}</${tag}>`);
    text.push(`${list ? '- ' : ''}${blockText}`);
  }
  if (currentList) html.push(`</${currentList}>`);
  if (!text.some((line) => /\S/.test(line))) invalid();
  return { html: html.join('\n'), text: text.join('\n\n') };
}
