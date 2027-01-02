/**
 * Mentions are stored inline in post and comment text as `@[Display Name](member-uuid)`.
 * Clients render them as highlighted names; notifications use the plain `@Name` form.
 */
export const MENTION_PATTERN =
  /@\[([^\]\n]{1,80})\]\(([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;

/** At most this many people are notified from one post or comment. */
export const MAX_MENTIONS = 10;

/** Unique member ids mentioned in the text, in order, capped at MAX_MENTIONS. */
export function mentionedMemberIds(text: string): string[] {
  const ids = new Set<string>();
  for (const match of text.matchAll(MENTION_PATTERN)) {
    ids.add(match[2].toLowerCase());
    if (ids.size >= MAX_MENTIONS) break;
  }
  return [...ids];
}

/** The text as people read it: `@[Mary Carter](id)` becomes `@Mary Carter`. */
export function withoutMentionMarkup(text: string): string {
  return text.replace(MENTION_PATTERN, '@$1');
}
