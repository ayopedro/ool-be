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
