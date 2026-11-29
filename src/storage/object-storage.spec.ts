import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), client: vi.fn() }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    constructor(options: unknown) {
      mocks.client(options);
    }
    send = mocks.send;
  },
  PutObjectCommand: class {
    constructor(public input: unknown) {}
  },
  GetObjectCommand: class {
    constructor(public input: unknown) {}
  },
}));

import { ObjectStorage } from './object-storage';

function configure(provider: string) {
  vi.stubEnv('STORAGE_PROVIDER', provider);
  vi.stubEnv('STORAGE_BUCKET', 'ool');
  vi.stubEnv('STORAGE_REGION', 'eu-west-1');
  vi.stubEnv('STORAGE_ENDPOINT', 'https://account.r2.cloudflarestorage.com');
  vi.stubEnv('STORAGE_ACCESS_KEY_ID', 'key');
  vi.stubEnv('STORAGE_SECRET_ACCESS_KEY', 'secret');
  vi.stubEnv('STORAGE_PUBLIC_BASE_URL', 'https://files.example.test/');
}

describe('object storage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });

  it.each(['s3', 'r2'])(
    'stores and reads objects in one %s bucket',
    async (provider) => {
      configure(provider);
      const data = Buffer.from('pdf');
      mocks.send.mockResolvedValueOnce({}).mockResolvedValueOnce({
        Body: { transformToByteArray: async () => data },
      });
      const storage = new ObjectStorage();
      await storage.put('bulletins/one.pdf', data, 'application/pdf');
      expect(await storage.get('bulletins/one.pdf')).toEqual(data);
      expect(mocks.send.mock.calls[0][0].input).toEqual({
        Bucket: 'ool',
        Key: 'bulletins/one.pdf',
        Body: data,
        ContentType: 'application/pdf',
      });
      expect(mocks.send.mock.calls[1][0].input).toEqual({
        Bucket: 'ool',
        Key: 'bulletins/one.pdf',
      });
      expect(mocks.client).toHaveBeenCalledTimes(1);
      expect(mocks.client).toHaveBeenCalledWith(
        expect.objectContaining({
          region: provider === 's3' ? 'eu-west-1' : 'auto',
          ...(provider === 'r2' && {
            endpoint: 'https://account.r2.cloudflarestorage.com/',
          }),
        }),
      );
    },
  );

  it('builds public URLs from the bucket domain', () => {
    configure('r2');
    expect(new ObjectStorage().publicUrl('images/events/a.png')).toBe(
      'https://files.example.test/images/events/a.png',
    );
  });

  it('rejects missing configuration and unsafe URLs without calling storage', async () => {
    const storage = new ObjectStorage();
    await expect(
      storage.put('key', Buffer.from('x'), 'text/plain'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    configure('r2');
    vi.stubEnv('STORAGE_ENDPOINT', 'https://user:secret@example.com');
    await expect(
      storage.put('key', Buffer.from('x'), 'text/plain'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    vi.stubEnv('STORAGE_PUBLIC_BASE_URL', 'http://files.example.test');
    expect(() => storage.publicUrl('a')).toThrow(ServiceUnavailableException);
    vi.stubEnv('STORAGE_PROVIDER', 'cloudinary');
    await expect(
      storage.put('key', Buffer.from('x'), 'text/plain'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
