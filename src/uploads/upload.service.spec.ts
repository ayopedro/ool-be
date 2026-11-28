import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  command: vi.fn(),
  client: vi.fn(),
  configure: vi.fn(),
  upload: vi.fn(),
}));

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    constructor(options: unknown) {
      mocks.client(options);
    }
    send = mocks.send;
  },
  PutObjectCommand: class {
    constructor(input: unknown) {
      mocks.command(input);
    }
  },
}));
vi.mock('cloudinary', () => ({
  v2: { config: mocks.configure, uploader: { upload_stream: mocks.upload } },
}));

import { MAX_IMAGE_BYTES, UploadService } from './upload.service';

describe('image uploads', () => {
  const service = new UploadService();

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });

  it('rejects spoofed, oversized and unsupported images before calling a provider', async () => {
    await expect(
      service.image({ buffer: Buffer.from('not an image') }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.image({ buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const gif = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#fff' },
    })
      .gif()
      .toBuffer();
    await expect(service.image({ buffer: gif })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it.each(['s3', 'r2'])(
    'stores sanitized images using the %s provider',
    async (provider) => {
      vi.stubEnv('IMAGE_STORAGE_PROVIDER', provider);
      vi.stubEnv('IMAGE_STORAGE_BUCKET', 'test-bucket');
      vi.stubEnv('IMAGE_STORAGE_REGION', 'us-east-1');
      vi.stubEnv(
        'IMAGE_STORAGE_ENDPOINT',
        'https://account.r2.cloudflarestorage.com',
      );
      vi.stubEnv(
        'IMAGE_STORAGE_PUBLIC_BASE_URL',
        'https://images.example.test/assets',
      );
      vi.stubEnv('IMAGE_STORAGE_ACCESS_KEY_ID', 'key');
      vi.stubEnv('IMAGE_STORAGE_SECRET_ACCESS_KEY', 'secret');
      const image = await sharp({
        create: { width: 1, height: 1, channels: 3, background: '#fff' },
      })
        .jpeg()
        .withMetadata({ exif: { IFD0: { Artist: 'private' } } })
        .toBuffer();
      mocks.send.mockResolvedValue({});
      const result = await service.image({ buffer: image });
      expect(result.url).toMatch(
        /^https:\/\/images\.example\.test\/assets\/uploads\/[0-9a-f-]+\.jpeg$/,
      );
      const input = mocks.command.mock.calls[0][0] as {
        Bucket: string;
        ContentType: string;
        Body: Buffer;
      };
      expect(input).toMatchObject({
        Bucket: 'test-bucket',
        ContentType: 'image/jpeg',
      });
      expect((await sharp(input.Body).metadata()).exif).toBeUndefined();
      expect(mocks.client).toHaveBeenCalledWith(
        expect.objectContaining({
          region: provider === 's3' ? 'us-east-1' : 'auto',
          ...(provider === 'r2' && {
            endpoint: 'https://account.r2.cloudflarestorage.com/',
          }),
        }),
      );
    },
  );

  it('uploads to Cloudinary and surfaces missing configuration', async () => {
    const image = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer();
    vi.stubEnv('IMAGE_STORAGE_PROVIDER', 'cloudinary');
    await expect(service.image({ buffer: image })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test');
    vi.stubEnv('CLOUDINARY_API_KEY', 'key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'secret');
    mocks.upload.mockImplementation((_options, callback) => ({
      on: vi.fn(),
      end: () =>
        callback(undefined, {
          secure_url: 'https://res.cloudinary.com/test/image.png',
        }),
    }));
    await expect(service.image({ buffer: image })).resolves.toEqual({
      url: 'https://res.cloudinary.com/test/image.png',
    });
    expect(mocks.upload).toHaveBeenCalledWith(
      expect.objectContaining({ resource_type: 'auto', format: 'png' }),
      expect.any(Function),
    );
  });
});
