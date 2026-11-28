import { Cache } from '@nestjs/cache-manager';
import { describe, expect, it, vi } from 'vitest';
import { CacheService } from './cache.service';

describe('CacheService', () => {
  it('propagates cache failures instead of treating them as misses', async () => {
    const error = new Error('Redis unavailable');
    const store = { get: vi.fn().mockRejectedValue(error) };
    const cache = { stores: [store] } as unknown as Cache;
    const service = new CacheService(cache);

    await expect(service.get('key')).rejects.toBe(error);
  });
});
