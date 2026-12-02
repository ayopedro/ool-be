import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectStorage } from '../storage/object-storage';
import type { HomepageSettingsService } from './homepage-settings.service';
import { ShareImageService } from './share-image.service';

async function setup(heroImageUrl: string | null) {
  const photo = await sharp({
    create: { width: 2000, height: 2000, channels: 3, background: '#4a1a85' },
  })
    .jpeg()
    .toBuffer();
  const storage = {
    keyFromUrl: vi.fn((url: string) =>
      url.startsWith('https://bucket.test/') ? url.slice(19) : null,
    ),
    get: vi.fn().mockResolvedValue(photo),
  };
  const settings = {
    read: vi.fn().mockResolvedValue({ heroImageUrl, heroImageAlt: 'x' }),
  };
  return {
    storage,
    service: new ShareImageService(
      settings as unknown as HomepageSettingsService,
      storage as unknown as ObjectStorage,
    ),
  };
}

describe('share image', () => {
  it('crops our hero photo to 1200×630 and makes it only once', async () => {
    const { service, storage } = await setup(
      'https://bucket.test/images/homepage/hero.webp',
    );
    const image = await service.image();
    expect(await sharp(image!).metadata()).toMatchObject({
      format: 'jpeg',
      width: 1200,
      height: 630,
    });
    await service.image();
    expect(storage.get).toHaveBeenCalledOnce();
  });

  it('uses the default image without a hero, and never fetches other sites', async () => {
    expect(await (await setup(null)).service.image()).toBeNull();
    const elsewhere = await setup('https://elsewhere.test/photo.jpg');
    expect(await elsewhere.service.image()).toBeNull();
    expect(elsewhere.storage.get).not.toHaveBeenCalled();
  });
});
