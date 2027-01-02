/**
 * When the Help Bank terms last changed. People who agreed before this are asked again; change
 * it whenever the terms shown on the website change in a way people should see. It must not be
 * later than the day it's deployed, or agreeing wouldn't count until then.
 */
export const HELP_BANK_TERMS_UPDATED = new Date('2027-01-01T00:00:00Z');

/** Whether someone's agreement covers the current terms. */
export function hasCurrentTerms(acceptedAt: Date | null | undefined) {
  return Boolean(acceptedAt && acceptedAt >= HELP_BANK_TERMS_UPDATED);
}

/** An item or room goes to one person; a service can help many. */
export function takesOneRecipient(type: string) {
  return type !== 'SERVICE';
}
