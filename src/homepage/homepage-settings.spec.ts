import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { HomepageSettingsDto } from './homepage-settings.dto';
import { HomepageSettingsService } from './homepage-settings.service';

const errors = (body: object) =>
  validateSync(plainToInstance(HomepageSettingsDto, body)).map(
    (error) => error.property,
  );

describe('homepage settings', () => {
  it('accepts a photo with a description, or no photo', () => {
    expect(
      errors({
        heroImageUrl: 'https://cdn.example.test/uploads/hero.webp',
        heroImageAlt: 'The church family outside after the service',
      }),
    ).toEqual([]);
    expect(errors({ heroImageUrl: null, heroImageAlt: null })).toEqual([]);
  });

  it('rejects bad URLs and photos without a description', () => {
    expect(
      errors({ heroImageUrl: 'javascript:alert(1)', heroImageAlt: 'x' }),
    ).toEqual(['heroImageUrl']);
    expect(
      errors({
        heroImageUrl: 'https://example.test/a.png',
        heroImageAlt: '  ',
      }),
    ).toEqual(['heroImageAlt']);
    expect(
      errors({
        heroImageUrl: 'https://example.test/a.png',
        heroImageAlt: null,
      }),
    ).toEqual(['heroImageAlt']);
  });

  it('returns nulls before anything is saved', async () => {
    const service = new HomepageSettingsService({
      homepageSettings: { findUnique: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaService);
    await expect(service.read()).resolves.toEqual({
      heroImageUrl: null,
      heroImageAlt: null,
    });
  });

  it('clears the description when the photo is cleared', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const service = new HomepageSettingsService({
      homepageSettings: { upsert },
    } as unknown as PrismaService);
    await service.save({ heroImageUrl: null, heroImageAlt: 'stale' });
    expect(upsert.mock.calls[0][0].update).toEqual({
      heroImageUrl: null,
      heroImageAlt: null,
    });
  });
});
