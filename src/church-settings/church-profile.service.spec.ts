import { describe, expect, it, vi } from 'vitest';
import { ChurchProfileService } from './church-profile.service';
import { emailChurch } from '../messaging/email-church';
import type { PrismaService } from '../database/prisma.service';

function setup(saved: Record<string, unknown> | null = null) {
  let row = saved;
  const prisma = {
    churchProfile: {
      findUnique: vi.fn(async () => row),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
        row = create;
        return row;
      }),
    },
    churchSettings: {
      findUnique: vi.fn(async () => ({ churchPhone: '023 8000 0000' })),
    },
  };
  return {
    prisma,
    service: new ChurchProfileService(prisma as unknown as PrismaService),
  };
}

describe('ChurchProfileService', () => {
  it('saves the profile and updates what emails say', async () => {
    const { service, prisma } = setup();
    const profile = await service.save({
      name: 'Oasis of Life',
      formalName: 'RCCG Oasis of Life',
      venueName: 'The Hall',
      streetAddress: '1 New Street',
      town: 'Southampton',
      postcode: 'so14 1aa',
      services: [
        {
          name: 'Sunday Service',
          day: 'Sundays',
          times: ['10:00am - 12:00pm'],
          online: true,
        },
      ],
    });
    expect(prisma.churchProfile.upsert).toHaveBeenCalledOnce();
    expect(profile.postcode).toBe('SO14 1AA');
    expect(profile.phone).toBe('023 8000 0000');
    expect(emailChurch().where).toBe(
      'At The Hall, 1 New Street, or online on our livestream.',
    );
    expect(emailChurch().address).toBe(
      'The Hall, 1 New Street, Southampton SO14 1AA',
    );
  });

  it('keeps the last copy for emails when the database is unreachable', async () => {
    const { service, prisma } = setup();
    prisma.churchProfile.findUnique.mockRejectedValueOnce(new Error('down'));
    const before = emailChurch();
    await expect(service.refreshEmails()).resolves.toBeUndefined();
    expect(emailChurch()).toEqual(before);
  });
});
