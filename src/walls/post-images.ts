import { BadRequestException } from '@nestjs/common';
import { STORAGE_FOLDERS, storageKeyFromUrl } from '../storage/object-storage';

/** The most photos one wall post can carry. */
export const MAX_POST_IMAGES = 4;

const POST_IMAGE_KEY = new RegExp(
  `^${STORAGE_FOLDERS.postImages}/[0-9a-f-]{36}\\.webp$`,
);

/** Whether a URL is a photo our upload endpoint stored for a wall post. */
export function isPostImage(url: string) {
  const key = storageKeyFromUrl(url);
  return Boolean(key && POST_IMAGE_KEY.test(key));
}

/**
 * The text and photos of a new wall post, checked: it needs words or a photo, and photos must
 * have come from POST /uploads/post-images.
 */
export function postBody(content: string | undefined, images?: string[]) {
  const text = content?.trim() ?? '';
  const photos = [...new Set(images ?? [])];
  if (photos.length > MAX_POST_IMAGES)
    throw new BadRequestException(
      `A post can have up to ${MAX_POST_IMAGES} photos`,
    );
  if (!photos.every(isPostImage))
    throw new BadRequestException('Upload photos before adding them to a post');
  if (!text && !photos.length)
    throw new BadRequestException('Write something or add a photo');
  return { content: text, images: photos };
}

/** A line for notifications about a post: its text, or a note that it shares photos. */
export function postPreview(post: { content: string; images?: string[] }) {
  const text = post.content.trim();
  if (text) return text.length > 80 ? `${text.slice(0, 77)}…` : text;
  const count = post.images?.length ?? 0;
  return count > 1 ? `Shared ${count} photos` : 'Shared a photo';
}
