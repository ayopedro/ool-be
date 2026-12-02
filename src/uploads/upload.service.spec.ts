import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjectStorage } from '../storage/object-storage';
import { MAX_IMAGE_BYTES, UploadService } from './upload.service';

describe('image uploads', () => {
  const put = vi.fn();
  const storage = {
    put,
    publicUrl: (key: string) => `https://files.example.test/${key}`,
  } as unknown as ObjectStorage;
  const service = new UploadService(storage);

  beforeEach(() => vi.resetAllMocks());

  it('rejects spoofed, oversized and unsupported images before storing anything', async () => {
    await expect(
      service.image({ buffer: Buffer.from('not an image') }, 'images/general'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.image(
        { buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) },
        'images/general',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    const gif = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#fff' },
    })
      .gif()
      .toBuffer();
    await expect(
      service.image({ buffer: gif }, 'images/general'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(put).not.toHaveBeenCalled();
  });

  it('strips metadata and stores the image in the given folder', async () => {
    const image = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#fff' },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Artist: 'private' } } })
      .toBuffer();
    const result = await service.image({ buffer: image }, 'images/events');
    const [key, body, contentType] = put.mock.calls[0] as [
      string,
      Buffer,
      string,
    ];
    expect(key).toMatch(/^images\/events\/[0-9a-f-]+\.jpeg$/);
    expect(contentType).toBe('image/jpeg');
    expect((await sharp(body).metadata()).exif).toBeUndefined();
    expect(result).toEqual({ url: `https://files.example.test/${key}` });
  });
});

describe('profile photos', () => {
  const put = vi.fn();
  const remove = vi.fn();
  const storage = {
    put,
    delete: remove,
    publicUrl: (key: string) => `https://files.example.test/${key}`,
    keyFromUrl: (url: string) =>
      url.startsWith('https://files.example.test/')
        ? url.slice('https://files.example.test/'.length)
        : null,
  } as unknown as ObjectStorage;
  const service = new UploadService(storage);

  beforeEach(() => vi.resetAllMocks());

  it('crops photos square at 512px and stores them as WebP', async () => {
    const wide = await sharp({
      create: { width: 900, height: 300, channels: 3, background: '#c33' },
    })
      .png()
      .toBuffer();
    const { url } = await service.photo({ buffer: wide }, 'images/photos');
    expect(url).toMatch(
      /^https:\/\/files\.example\.test\/images\/photos\/.+\.webp$/,
    );
    const [, data, type] = put.mock.calls[0];
    expect(type).toBe('image/webp');
    const stored = await sharp(data as Buffer).metadata();
    expect([stored.width, stored.height, stored.format]).toEqual([
      512,
      512,
      'webp',
    ]);
  });

  it('removes only our own files, and never fails', async () => {
    await service.remove('https://files.example.test/images/photos/old.webp');
    expect(remove).toHaveBeenCalledWith('images/photos/old.webp');
    remove.mockClear();
    await service.remove('https://elsewhere.example/x.png');
    await service.remove(null);
    expect(remove).not.toHaveBeenCalled();
    remove.mockRejectedValue(new Error('gone'));
    await expect(
      service.remove('https://files.example.test/images/photos/x.webp'),
    ).resolves.toBeUndefined();
  });
});
