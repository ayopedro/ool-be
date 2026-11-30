import { describe, expect, it } from 'vitest';
import { isSenderAddress } from './sender-address';

describe('isSenderAddress', () => {
  it('accepts a bare address or a display name with an address', () => {
    for (const value of [
      'info@rccgsouthampton.org',
      'Oasis of Life <info@rccgsouthampton.org>',
      '"Oasis of Life" <info@rccgsouthampton.org>',
      'RCCG Oasis of Life Southampton<noreply@example.org>',
    ])
      expect(isSenderAddress(value)).toBe(true);
  });

  it('rejects names without an address, broken brackets and header injection', () => {
    for (const value of [
      'Oasis of Life',
      'Oasis of Life <not-an-email>',
      '<info@example.org>',
      'Oasis <info@example.org',
      'Oasis\r\nBcc: x@y.z <info@example.org>',
      '',
    ])
      expect(isSenderAddress(value)).toBe(false);
  });
});
