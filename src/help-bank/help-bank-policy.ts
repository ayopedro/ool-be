import {
  hasScope,
  type AuthenticatedUser,
  hasRole,
} from '../auth/authenticated-request';

export const HELP_BANK_MODERATE_SCOPE = 'helpbank:moderate';
export const MAX_OFFER_PHOTOS = 4;

export function canModerateHelpBank(user: AuthenticatedUser | undefined) {
  return Boolean(
    user && hasRole(user, 'admin') && hasScope(user, HELP_BANK_MODERATE_SCOPE),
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
  return (['location', 'roomAvailability'] as const).filter(
    (field) => !input[field]?.trim(),
  );
}

/** The most an item can be listed for: £10,000. */
export const MAX_ITEM_PRICE_PENCE = 1_000_000;

/**
 * A WhatsApp number as digits with the country code, for wa.me links, or null when it isn't one.
 * Accepts "+44 7700 900123", "0044 7700-900123" or "447700900123"; refuses a local "07700…"
 * because wa.me needs the country code.
 */
export function whatsappDigits(raw: string | null | undefined) {
  const compact = (raw ?? '').trim().replace(/[\s().-]/g, '');
  if (!compact) return null;
  let digits: string;
  if (compact.startsWith('+')) digits = compact.slice(1);
  else if (compact.startsWith('00')) digits = compact.slice(2);
  else if (compact.startsWith('0')) return null;
  else digits = compact;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/**
 * Every offer shows its price, so no one has to ask. Items give an amount (0 is free); services
 * and rooms describe theirs in words, as it can vary: "£15–£25 an hour", "From £450 a month".
 */
export function missingPrice(input: {
  type: string;
  itemPricePence?: number | null;
  roomPrice?: string | null;
}) {
  if (input.type === 'ITEM')
    return input.itemPricePence === undefined || input.itemPricePence === null;
  return !input.roomPrice?.trim();
}

/** Editing an offer sends it back for review unless it is already waiting or closed. */
export function statusAfterOwnerEdit(current: string) {
  return current === 'CLOSED' ? 'CLOSED' : 'PENDING';
}
