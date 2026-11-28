import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

export function normalizePhoneNumber(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 40) return undefined;
  const phone = parsePhoneNumberFromString(value.trim(), {
    defaultCountry: 'GB',
    extract: false,
  });
  return phone?.isValid() && !phone.ext ? phone.number : undefined;
}
