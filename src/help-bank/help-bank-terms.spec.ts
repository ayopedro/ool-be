import { describe, expect, it } from 'vitest';
import { HELP_BANK_TERMS_UPDATED, hasCurrentTerms } from './help-bank-terms';

describe('Help Bank terms', () => {
  it('counts agreeing now as agreeing to the current terms', () => {
    // A date in the future would make every agreement look out of date.
    expect(HELP_BANK_TERMS_UPDATED.getTime()).toBeLessThanOrEqual(Date.now());
    expect(hasCurrentTerms(new Date())).toBe(true);
  });

  it('asks again when the terms changed after someone agreed', () => {
    expect(
      hasCurrentTerms(new Date(HELP_BANK_TERMS_UPDATED.getTime() - 1)),
    ).toBe(false);
    expect(hasCurrentTerms(null)).toBe(false);
  });
});
