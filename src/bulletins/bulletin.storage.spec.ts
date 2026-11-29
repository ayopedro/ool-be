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

import { BulletinStorage } from './bulletin.storage';

describe('bulletin object storage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });

  it.each(['s3', 'r2'])(
    'stores and reads from a private %s bucket',
    async (provider) => {
      vi.stubEnv('BULLETIN_STORAGE_PROVIDER', provider);
      vi.stubEnv('BULLETIN_STORAGE_BUCKET', 'private-bucket');
      vi.stubEnv('BULLETIN_STORAGE_REGION', 'eu-west-1');
      vi.stubEnv(
        'BULLETIN_STORAGE_ENDPOINT',
        'https://account.r2.cloudflarestorage.com',
      );
      vi.stubEnv('BULLETIN_STORAGE_ACCESS_KEY_ID', 'key');
      vi.stubEnv('BULLETIN_STORAGE_SECRET_ACCESS_KEY', 'secret');
      const data = Buffer.from('pdf');
      mocks.send.mockResolvedValueOnce({}).mockResolvedValueOnce({
        Body: { transformToByteArray: async () => data },
      });
      const storage = new BulletinStorage();
      await storage.put('bulletins/one.pdf', data);
      expect(await storage.get('bulletins/one.pdf')).toEqual(data);
      expect(mocks.send.mock.calls[0][0].input).toEqual({
        Bucket: 'private-bucket',
        Key: 'bulletins/one.pdf',
        Body: data,
        ContentType: 'application/pdf',
      });
      expect(mocks.send.mock.calls[1][0].input).toEqual({
        Bucket: 'private-bucket',
        Key: 'bulletins/one.pdf',
      });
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

  it('rejects missing configuration and unsafe R2 endpoints', async () => {
    vi.stubEnv('BULLETIN_STORAGE_PROVIDER', '');
    const storage = new BulletinStorage();
    await expect(storage.put('key', Buffer.from('pdf'))).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    vi.stubEnv('BULLETIN_STORAGE_PROVIDER', 'r2');
    vi.stubEnv('BULLETIN_STORAGE_ENDPOINT', 'https://user:secret@example.com');
    await expect(storage.put('key', Buffer.from('pdf'))).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
