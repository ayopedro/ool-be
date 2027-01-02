import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import {
  canModerateHelpBank,
  missingPrice,
  missingRoomDetails,
  statusAfterOwnerEdit,
  validOfferPhotos,
  whatsappDigits,
} from './help-bank-policy';

const user = (
  role: string,
  scopes: string[] = [],
  isSuperAdmin = false,
): AuthenticatedUser => ({
  id: 'u',
  email: 'u@example.test',
  isActive: true,
  emailVerified: true,
  tokenVersion: 0,
  isSuperAdmin,
  roles: [{ name: role, scopes: [] }],
  permissionProfiles: [{ scopes: scopes.map((name) => ({ name })) }],
  member: null,
});

describe('help bank policy', () => {
  it('limits moderation to admins with the scope, or super admins', () => {
    expect(canModerateHelpBank(undefined)).toBe(false);
    expect(canModerateHelpBank(user('member', ['helpbank:moderate']))).toBe(
      false,
    );
    expect(canModerateHelpBank(user('admin'))).toBe(false);
    expect(canModerateHelpBank(user('admin', ['helpbank:moderate']))).toBe(
      true,
    );
    expect(canModerateHelpBank(user('admin', [], true))).toBe(true);
  });

  it('accepts up to four https photos', () => {
    expect(validOfferPhotos(undefined)).toBe(true);
    expect(validOfferPhotos(['https://cdn.example.test/a.webp'])).toBe(true);
    expect(validOfferPhotos(['http://cdn.example.test/a.webp'])).toBe(false);
    expect(validOfferPhotos(['not a url'])).toBe(false);
    expect(
      validOfferPhotos(Array(5).fill('https://cdn.example.test/a.webp')),
    ).toBe(false);
  });

  it('requires room details only for rooms', () => {
    expect(missingRoomDetails({ type: 'ITEM' })).toEqual([]);
    expect(
      missingRoomDetails({
        type: 'ROOM',
        location: 'Portswood',
        roomPrice: ' ',
        roomAvailability: null,
      }),
    ).toEqual(['roomAvailability']);
  });

  it('sends edited offers back for review', () => {
    expect(statusAfterOwnerEdit('APPROVED')).toBe('PENDING');
    expect(statusAfterOwnerEdit('CHANGES_REQUESTED')).toBe('PENDING');
    expect(statusAfterOwnerEdit('CLOSED')).toBe('CLOSED');
  });
});

describe('help bank prices', () => {
  it('needs a price on every offer: an amount for items (0 is free), words for the rest', () => {
    expect(missingPrice({ type: 'ITEM' })).toBe(true);
    expect(missingPrice({ type: 'ITEM', itemPricePence: 0 })).toBe(false);
    expect(missingPrice({ type: 'ITEM', itemPricePence: 1250 })).toBe(false);
    expect(missingPrice({ type: 'SERVICE', roomPrice: ' ' })).toBe(true);
    expect(
      missingPrice({ type: 'SERVICE', roomPrice: '£15–£25 an hour' }),
    ).toBe(false);
    expect(missingPrice({ type: 'ROOM' })).toBe(true);
    expect(missingPrice({ type: 'ROOM', roomPrice: 'From £450 a month' })).toBe(
      false,
    );
  });
});

describe('whatsappDigits', () => {
  it('keeps the country code and drops spacing', () => {
    expect(whatsappDigits('+44 7700 900123')).toBe('447700900123');
    expect(whatsappDigits('0044 (7700) 900-123')).toBe('447700900123');
    expect(whatsappDigits('447700900123')).toBe('447700900123');
  });

  it('refuses numbers without a country code, and junk', () => {
    expect(whatsappDigits('07700 900123')).toBeNull();
    expect(whatsappDigits('+44 77')).toBeNull();
    expect(whatsappDigits('call me')).toBeNull();
    expect(whatsappDigits('')).toBeNull();
  });
});
