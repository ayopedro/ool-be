import { describe, expect, it, vi } from 'vitest';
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
    const helpBankReviewed = vi.fn();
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
        helpBankReviewed,
      } as unknown as NotificationsService,
    );

    await service.decide(moderator, 'offer', { decision: 'APPROVED' });

    expect(helpBankReviewed).toHaveBeenCalledWith({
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
