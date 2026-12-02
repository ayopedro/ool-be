import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { ObjectStorage } from '../storage/object-storage';
import { HomepageSettingsService } from './homepage-settings.service';

/** The size link previews (WhatsApp, Facebook, iMessage…) expect. */
export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;

/**
 * The homepage hero photo, cropped for link previews. Made once per photo and kept in memory,
 * so a new hero shows in previews as soon as it's saved.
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
      const source = await this.storage.get(key);
      const image = await sharp(source, { limitInputPixels: 50_000_000 })
        .rotate()
        .resize(SHARE_WIDTH, SHARE_HEIGHT, {
          fit: 'cover',
          position: sharp.strategy.attention,
        })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      this.cache = { url: heroImageUrl, image };
      return image;
    } catch (error) {
      this.logger.warn(
        `Could not make the share image: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }
}
