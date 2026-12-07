import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { ObjectStorage } from '../storage/object-storage';
import { HomepageSettingsService } from './homepage-settings.service';
import { errorMessage } from '../common/errors';

/** The size link previews (WhatsApp, Facebook, iMessage…) expect. */
export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;

/**
 * The website's share card without its photo: the logo, name, welcome and service times on the
 * church colours. The text is drawn in a browser beforehand, as the server has no fonts. The
 * hero photo goes in the space on the right.
 */
const FRAME = join(__dirname, 'assets', 'share-frame.jpg');
const PHOTO = { left: 720, top: 0, width: 480, height: 620 };
/** Blends the photo's left edge into the purple, as on the original card. */
const FADE = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${PHOTO.width}" height="${PHOTO.height}"><defs><linearGradient id="f" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#1f0f3e"/><stop offset=".35" stop-color="#1f0f3e" stop-opacity=".55"/><stop offset="1" stop-color="#4a1a85" stop-opacity=".2"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#f)"/></svg>`,
);

/** The share card with a photo on the right. */
export async function shareCard(photo: Buffer | Uint8Array) {
  const fitted = await sharp(photo, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize(PHOTO.width, PHOTO.height, {
      fit: 'cover',
      position: sharp.strategy.attention,
    })
    .toBuffer();
  return sharp(readFileSync(FRAME))
    .composite([
      { input: fitted, left: PHOTO.left, top: PHOTO.top },
      { input: FADE, left: PHOTO.left, top: PHOTO.top },
    ])
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
}

/**
 * The share card with the homepage hero photo, for link previews. Made once per photo and kept in
 * memory, so a new hero shows in previews as soon as it's saved.
 */
@Injectable()
export class ShareImageService {
  private readonly logger = new Logger(ShareImageService.name);
  private cache: { url: string; image: Buffer } | null = null;

  constructor(
    private readonly settings: HomepageSettingsService,
    private readonly storage: ObjectStorage,
  ) {}

  /** The JPEG, or null when there's no hero photo of our own (the site's default image is used). */
  async image(): Promise<Buffer | null> {
    const { heroImageUrl } = await this.settings.read();
    if (!heroImageUrl) return null;
    if (this.cache?.url === heroImageUrl) return this.cache.image;
    // Only photos in our own bucket: never fetch other addresses from the server.
    const key = this.storage.keyFromUrl(heroImageUrl);
    if (!key) return null;
    try {
      const image = await shareCard(await this.storage.get(key));
      this.cache = { url: heroImageUrl, image };
      return image;
    } catch (error) {
      this.logger.warn(
        `Could not make the share image: ${errorMessage(error)}`,
      );
      return null;
    }
  }
}
