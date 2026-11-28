import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CacheService } from '../cache/cache.service';
import { PrismaService } from '../database/prisma.service';
import { HealthService } from './health.service';

describe('HealthService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports database and Redis as ready when both checks succeed', async () => {
    const module = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: PrismaService, useValue: { $queryRaw: vi.fn() } },
        { provide: CacheService, useValue: { get: vi.fn() } },
      ],
    }).compile();

    await expect(module.get(HealthService).checkReadiness()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up' },
    });
    await module.close();
  });

  it('reports the failed dependency without exposing its error', async () => {
    const module = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: PrismaService, useValue: { $queryRaw: vi.fn() } },
        {
          provide: CacheService,
          useValue: {
            get: vi.fn().mockRejectedValue(new Error('secret detail')),
          },
        },
      ],
    }).compile();

    await expect(
      module.get(HealthService).checkReadiness(),
    ).rejects.toMatchObject({
      response: {
        message: 'Readiness check failed',
        errors: { redis: ['unavailable'] },
      },
      status: 503,
    });
    await module.close();
  });
});
