import {
  hasScope,
  type AuthenticatedUser,
} from '../auth/authenticated-request';

export const HELP_BANK_MODERATE_SCOPE = 'helpbank:moderate';
export const MAX_OFFER_PHOTOS = 4;

export function canModerateHelpBank(user: AuthenticatedUser | undefined) {
  return Boolean(
    user &&
    user.role.name === 'admin' &&
    hasScope(user, HELP_BANK_MODERATE_SCOPE),
  );
}

/** Photos must be HTTPS links (in practice, ones returned by our upload endpoint). */
export function validOfferPhotos(photos: string[] | undefined) {
  if (!photos) return true;
  if (photos.length > MAX_OFFER_PHOTOS) return false;
  return photos.every((photo) => {
    try {
      return new URL(photo).protocol === 'https:';
    } catch {
      return false;
    }
  });
}

/** Rooms need enough detail to be useful, and only a general location (never a full address). */
export function missingRoomDetails(input: {
  type: string;
  location?: string | null;
  roomPrice?: string | null;
  roomAvailability?: string | null;
}) {
  if (input.type !== 'ROOM') return [];
  return (['location', 'roomPrice', 'roomAvailability'] as const).filter(
    (field) => !input[field]?.trim(),
  );
}

/** Editing an offer sends it back for review unless it is already waiting or closed. */
export function statusAfterOwnerEdit(current: string) {
  return current === 'CLOSED' ? 'CLOSED' : 'PENDING';
}
