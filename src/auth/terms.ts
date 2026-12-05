/**
 * The version of the terms of use people agree to, as the date it was
 * published on the website. Change it when the terms change, and everyone is
 * asked to agree again.
 */
export const TERMS_VERSION = '2026-12-05';

/** The columns to set when someone agrees to the current terms. */
export function termsAccepted(now = new Date()) {
  return { termsVersion: TERMS_VERSION, termsAcceptedAt: now };
}
