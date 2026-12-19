const EMAIL =
  /([a-z0-9._%+-])[a-z0-9._%+-]*@([a-z0-9])[a-z0-9-]*((?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi;

/** Masks email addresses, keeping the first letter of the name and domain: a***@g***.com. */
export function maskEmailText(text: string): string {
  return text.replace(
    EMAIL,
    (_, first: string, domain: string, rest: string) => {
      const tld = rest.slice(rest.lastIndexOf('.'));
      return `${first}***@${domain}***${tld}`;
    },
  );
}

/** Masks email addresses in a log message: strings, errors and plain objects or arrays. */
export function maskEmails(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value === 'string') return maskEmailText(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (value instanceof Error) {
    const masked = new Error(maskEmailText(value.message));
    masked.name = value.name;
    masked.stack = value.stack && maskEmailText(value.stack);
    return masked;
  }
  if (Array.isArray(value)) return value.map((item) => maskEmails(item, seen));
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, maskEmails(entry, seen)]),
  );
}
