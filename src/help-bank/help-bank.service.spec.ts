import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { UploadService } from '../uploads/upload.service';
import { HelpBankService, reviewNotice } from './help-bank.service';

const moderator: AuthenticatedUser = {
  id: 'moderator',
  email: 'moderator@example.test',
  isActive: true,
  emailVerified: true,
  tokenVersion: 0,
  isSuperAdmin: false,
  roles: [{ name: 'admin', scopes: [] }],
  permissionProfiles: [{ scopes: [{ name: 'helpbank:moderate' }] }],
  member: null,
};

describe('Help Bank reviews', () => {
  it('tells the person who shared the offer what was decided', async () => {
    const helpBank = vi.fn();
    const prisma = {
      helpOffer: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'offer',
          title: 'Lifts to church',
          ownerUserId: 'owner',
        }),
        update: vi.fn().mockResolvedValue({
          id: 'offer',
          status: 'APPROVED',
          reviewNote: null,
        }),
      },
    } as unknown as PrismaService;
    const service = new HelpBankService(
      prisma,
      {} as UploadService,
      {
        helpBank,
      } as unknown as NotificationsService,
    );

    await service.decide(moderator, 'offer', { decision: 'APPROVED' });

    expect(helpBank).toHaveBeenCalledWith({
      recipientUserId: 'owner',
      offerId: 'offer',
      title: 'Your Help Bank offer is live',
      body: '“Lifts to church” is now on the Help Bank for others to see.',
    });
  });

  it('passes on the moderator’s note when changes are needed or it is declined', () => {
    expect(
      reviewNotice('Spare room', 'CHANGES_REQUESTED', 'Please add the area.')
        .body,
    ).toBe(
      '“Spare room” needs a small change before it goes live. Please add the area.',
    );
    expect(reviewNotice('Spare room', 'DECLINED', null)).toEqual({
      title: 'Your Help Bank offer wasn’t approved',
      body: '“Spare room” won’t be shared on the Help Bank.',
    });
  });
});

describe('Help Bank terms and handovers', () => {
  const member: AuthenticatedUser = {
    ...moderator,
    id: 'owner',
    roles: [{ name: 'member', scopes: [] }],
    permissionProfiles: [],
    member: { id: 'm1' } as AuthenticatedUser['member'],
  };

  function setup(offer: Record<string, unknown>, agreed = true) {
    const helpBank = vi.fn();
    const tx = {
      helpHandover: {
        create: vi
          .fn()
          .mockResolvedValue({ id: 'h1', createdAt: new Date('2027-01-24') }),
      },
      helpOffer: { update: vi.fn() },
    };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          helpBankTermsAcceptedAt: agreed ? new Date('2027-02-01') : null,
        }),
      },
      helpOffer: { findUnique: vi.fn().mockResolvedValue(offer) },
      helpInterest: {
        findUnique: vi
          .fn()
          .mockImplementation(({ where }) =>
            where.offerId_userId.userId === 'ruth' ? { userId: 'ruth' } : null,
          ),
      },
      helpHandover: { findFirst: vi.fn().mockResolvedValue(null) },
      helpRequest: { create: vi.fn() },
      $transaction: (run: (client: typeof tx) => unknown) => run(tx),
    } as unknown as PrismaService;
    const service = new HelpBankService(
      prisma,
      {} as UploadService,
      {
        helpBank,
      } as unknown as NotificationsService,
    );
    return { service, prisma, tx, helpBank };
  }
  const item = {
    id: 'offer',
    type: 'ITEM',
    title: 'Baby cot',
    status: 'APPROVED',
    ownerUserId: 'owner',
    owner: { member: { firstName: 'Mary' } },
  };

  it('asks for the terms before someone asks for help', async () => {
    const { service, prisma } = setup(item, false);
    await expect(
      service.createRequest(member, { title: 'Lift', details: 'Sunday' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.helpRequest.create).not.toHaveBeenCalled();
  });

  it('marks an item as taken by someone who showed interest, and tells them', async () => {
    const { service, tx, helpBank } = setup(item);
    const result = await service.addHandover(member, 'offer', {
      recipientUserId: 'ruth',
    });
    expect(result.status).toBe('TAKEN');
    expect(tx.helpOffer.update).toHaveBeenCalledWith({
      where: { id: 'offer' },
      data: { status: 'TAKEN' },
    });
    expect(helpBank).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'ruth',
        body: 'Mary has marked “Baby cot” as gone to you.',
      }),
    );
  });

  it('keeps a service up after recording someone it helped', async () => {
    const { service, tx } = setup({ ...item, type: 'SERVICE' });
    const result = await service.addHandover(member, 'offer', {
      recipientUserId: null,
    });
    expect(result.status).toBe('APPROVED');
    expect(tx.helpOffer.update).not.toHaveBeenCalled();
  });

  it('only records people who showed interest', async () => {
    const { service } = setup(item);
    await expect(
      service.addHandover(member, 'offer', { recipientUserId: 'stranger' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Help Bank contact details', () => {
  const offerRow = {
    id: 'offer',
    type: 'ITEM',
    title: 'Baby cot',
    category: 'Baby',
    description: 'Good as new',
    location: null,
    roomPrice: null,
    roomAvailability: null,
    itemPricePence: 0,
    photos: [],
    createdAt: new Date('2027-01-20'),
    ownerUserId: 'owner',
    contactMethod: 'WHATSAPP',
    whatsappNumber: '447700900123',
    status: 'APPROVED',
    owner: { email: 'mary@example.org', member: { firstName: 'Mary' } },
    _count: { interests: 1, handovers: 0 },
  };
  const viewer = {
    id: 'ruth',
    roles: [],
    permissionProfiles: [],
  } as unknown as AuthenticatedUser;

  function service(interested: boolean) {
    const prisma = {
      helpOffer: {
        findMany: vi.fn().mockResolvedValue([offerRow]),
        findUnique: vi.fn().mockResolvedValue(offerRow),
      },
      helpInterest: {
        findMany: vi
          .fn()
          .mockResolvedValue(interested ? [{ offerId: 'offer' }] : []),
        findUnique: vi
          .fn()
          .mockResolvedValue(interested ? { offerId: 'offer' } : null),
      },
    } as unknown as PrismaService;
    return new HelpBankService(
      prisma,
      {} as UploadService,
      {} as NotificationsService,
    );
  }

  it('hides how to get in touch until someone shows interest', async () => {
    const { items } = await service(false).listOffers({}, viewer);
    expect(items[0].contact).toBeNull();
    expect(JSON.stringify(items)).not.toContain('447700900123');
    expect(JSON.stringify(items)).not.toContain('mary@example.org');
  });

  it('gives interested people the WhatsApp number, not the email', async () => {
    const offer = await service(true).offer('offer', viewer);
    expect(offer.contact).toEqual({
      method: 'WHATSAPP',
      whatsapp: '447700900123',
      email: null,
    });
  });
});
