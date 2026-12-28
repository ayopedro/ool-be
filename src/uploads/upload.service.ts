import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ObjectStorage, STORAGE_FOLDERS } from '../storage/object-storage';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;

/** Where an image from POST /uploads/images is stored, under images/. */
export const IMAGE_FOLDERS = [
  'events',
  'announcements',
  'homepage',
  'groups',
  'departments',
  'general',
] as const;
export type ImageFolder = (typeof IMAGE_FOLDERS)[number];

@Injectable()
export class UploadService {
  constructor(private readonly storage: ObjectStorage) {}

  private async read(file: { buffer: Buffer } | undefined) {
    if (
      !file?.buffer ||
      file.buffer.length === 0 ||
      file.buffer.length > MAX_IMAGE_BYTES
    ) {
      throw new BadRequestException('An image up to 5 MiB is required');
    }
    try {
      const input = sharp(file.buffer, {
        limitInputPixels: MAX_IMAGE_PIXELS,
        failOn: 'error',
      });
      const metadata = await input.metadata();
      if (
        !['jpeg', 'png', 'webp'].includes(metadata.format ?? '') ||
        (metadata.pages ?? 1) !== 1
      )
        throw new Error('Unsupported image');
      return input;
    } catch {
      throw new BadRequestException('Use a valid JPEG, PNG, or WebP image');
    }
  }

  /** A profile photo: cropped square, 512px, stored as WebP under `folder`. */
  async photo(file: { buffer: Buffer } | undefined, folder: string) {
    const input = await this.read(file);
    const data = await input
      .rotate()
      .resize(512, 512, { fit: 'cover', position: 'attention' })
      .webp({ quality: 82 })
      .toBuffer();
    const key = `${folder}/${randomUUID()}.webp`;
    await this.storage.put(key, data, 'image/webp');
    return { url: this.storage.publicUrl(key) };
  }

  /** A photo for a wall post: at most 1600px on its longest side, stored as WebP. */
  async postImage(file: { buffer: Buffer } | undefined) {
    const input = await this.read(file);
    const data = await input
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    const key = `${STORAGE_FOLDERS.postImages}/${randomUUID()}.webp`;
    await this.storage.put(key, data, 'image/webp');
    return { url: this.storage.publicUrl(key) };
  }

  /** Removes an image we stored, given its public URL. Never throws. */
  async remove(url: string | null | undefined) {
    const key = url ? this.storage.keyFromUrl(url) : null;
    if (!key) return;
    try {
      await this.storage.delete(key);
    } catch {
      // A stray file is harmless; the record has already moved on.
    }
  }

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
