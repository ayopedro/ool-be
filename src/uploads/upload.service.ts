import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ObjectStorage } from '../storage/object-storage';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;

/** Where an image from POST /uploads/images is stored, under images/. */
export const IMAGE_FOLDERS = [
  'events',
  'announcements',
  'homepage',
  'general',
] as const;
export type ImageFolder = (typeof IMAGE_FOLDERS)[number];

@Injectable()
export class UploadService {
  constructor(@Inject(ObjectStorage) private readonly storage: ObjectStorage) {}

  /** Validates and re-encodes an image, then stores it under `folder`. */
  async image(file: { buffer: Buffer } | undefined, folder: string) {
    if (
      !file?.buffer ||
      file.buffer.length === 0 ||
      file.buffer.length > MAX_IMAGE_BYTES
    ) {
      throw new BadRequestException('An image up to 5 MiB is required');
    }

    let data: Buffer;
    let format: 'jpeg' | 'png' | 'webp';
    try {
      const input = sharp(file.buffer, {
        limitInputPixels: MAX_IMAGE_PIXELS,
        failOn: 'error',
      });
      const metadata = await input.metadata();
      if (
        (metadata.format !== 'jpeg' &&
          metadata.format !== 'png' &&
          metadata.format !== 'webp') ||
        (metadata.pages ?? 1) !== 1
      ) {
        throw new Error('Unsupported image');
      }
      format = metadata.format;
      data = await input.rotate().toFormat(format).toBuffer();
    } catch {
      throw new BadRequestException('Use a valid JPEG, PNG, or WebP image');
    }

    const key = `${folder}/${randomUUID()}.${format}`;
    await this.storage.put(key, data, `image/${format}`);
    return { url: this.storage.publicUrl(key) };
  }
}
