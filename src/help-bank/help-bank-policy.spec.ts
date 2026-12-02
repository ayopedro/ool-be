import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import {
  canModerateHelpBank,
  missingRoomDetails,
  statusAfterOwnerEdit,
  validOfferPhotos,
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
    ).toEqual(['roomPrice', 'roomAvailability']);
  });

  it('sends edited offers back for review', () => {
    expect(statusAfterOwnerEdit('APPROVED')).toBe('PENDING');
    expect(statusAfterOwnerEdit('CHANGES_REQUESTED')).toBe('PENDING');
    expect(statusAfterOwnerEdit('CLOSED')).toBe('CLOSED');
  });
});
