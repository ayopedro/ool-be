import { isEmail, ValidateBy, type ValidationOptions } from 'class-validator';

/**
 * A sender as email providers accept it: a bare address, or a display name with the
 * address in angle brackets, e.g. `Oasis of Life <info@rccgsouthampton.org>`.
 */
export function isSenderAddress(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const sender = value.trim();
  if (!sender || sender.length > 254 || /[\r\n]/.test(sender)) return false;
  const named = /^(.+?)\s*<([^<>\s]+)>$/.exec(sender);
  if (!named) return isEmail(sender);
  const name = named[1].trim().replace(/^"(.*)"$/, '$1');
  return (
    name.length > 0 &&
    name.length <= 120 &&
    !/[<>"]/.test(name) &&
    isEmail(named[2])
  );
}

export function IsSenderAddress(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isSenderAddress',
      validator: {
        validate: isSenderAddress,
        defaultMessage: () =>
          'Use an email address, or a name and address like Oasis of Life <info@example.org>',
      },
    },
    options,
  );
}
