import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { ChurchSettingsService } from './church-settings.service';

function service(saved: Record<string, unknown> | null) {
  const findUnique = vi.fn().mockResolvedValue(saved);
  const upsert = vi.fn().mockResolvedValue({});
  const prisma = {
    churchSettings: { findUnique, upsert },
  } as unknown as PrismaService;
  return { settings: new ChurchSettingsService(prisma), upsert };
}

const banner = {
  bannerEnabled: true,
  bannerMessage: 'Service starts at 11am this Sunday',
  bannerTone: 'info',
  bannerAudience: 'members',
  bannerLinkUrl: null,
  bannerLinkLabel: null,
  bannerUpdatedAt: new Date('2026-11-30T09:00:00Z'),
};

describe('ChurchSettingsService', () => {
  it('falls back to sensible defaults before anything is saved', async () => {
    const { settings } = service(null);
    await expect(settings.public(false)).resolves.toEqual({
      intercessorPhone: null,
      churchPhone: null,
      carePhone: null,
      givingReasons: [],
      givingAccounts: [],
      onlineGiving: false,
      banner: null,
    });
  });

  it('only shows a members banner to signed-in visitors', async () => {
    const { settings } = service({ ...banner, givingAccounts: [] });
    expect((await settings.public(false)).banner).toBeNull();
    expect((await settings.public(true)).banner).toMatchObject({
      message: 'Service starts at 11am this Sunday',
      version: '2026-11-30T09:00:00.000Z',
    });
  });

  it('bumps the banner version only when the banner changes', async () => {
    const { settings, upsert } = service({ ...banner, givingAccounts: [] });
    const dto = {
      intercessorPhone: '+44 7700 900123',
      givingAccounts: [{ label: 'Tithes', accountName: 'RCCG Oasis of Life' }],
      bannerEnabled: true,
      bannerMessage: 'Service starts at 11am this Sunday',
      bannerTone: 'info' as const,
      bannerAudience: 'members' as const,
      bannerLinkUrl: null,
      bannerLinkLabel: null,
    };
    await settings.save(dto);
    expect(upsert.mock.calls[0][0].update).not.toHaveProperty(
      'bannerUpdatedAt',
    );
    await settings.save({ ...dto, bannerMessage: 'New time: 10am' });
    expect(upsert.mock.calls[1][0].update.bannerUpdatedAt).toBeInstanceOf(Date);
    expect(upsert.mock.calls[1][0].update.givingAccounts[0]).toMatchObject({
      label: 'Tithes',
      sortCode: null,
    });
  });

  it('keeps giving reasons, dropping links that are not https', async () => {
    const { settings } = service({
      givingReasons: [
        {
          label: 'Tithe',
          url: 'https://pay.example/tithe',
          reference: 'TITHE',
        },
        { label: 'Offering', url: 'javascript:alert(1)' },
        { label: '' },
      ],
      givingAccounts: [],
    });
    expect((await settings.public(false)).givingReasons).toEqual([
      {
        label: 'Tithe',
        description: null,
        url: 'https://pay.example/tithe',
        reference: 'TITHE',
      },
      { label: 'Offering', description: null, url: null, reference: null },
    ]);
  });
});
