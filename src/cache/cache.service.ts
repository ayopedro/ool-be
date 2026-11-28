import { Cache } from '@nestjs/cache-manager';
import { Injectable } from '@nestjs/common';

@Injectable()
export class CacheService {
  private readonly store: Cache['stores'][number];

  constructor(cache: Cache) {
    const store = cache.stores[0];
    if (!store) {
      throw new Error('Redis cache store is not configured');
    }
    this.store = store;
  }

  get<T>(key: string): Promise<T | undefined> {
    return this.store.get<T>(key);
  }

  set<T>(key: string, value: T, ttl?: number): Promise<boolean> {
    return this.store.set(key, value, ttl);
  }

  delete(key: string): Promise<boolean> {
    return this.store.delete(key);
  }
}
