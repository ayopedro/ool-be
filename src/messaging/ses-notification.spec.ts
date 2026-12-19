import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { EmailSuppressionService } from './email-suppression.service';
import { normaliseEmail, suppressionFrom } from './ses-notification';

describe('SES notifications', () => {
  it('suppresses hard bounces and complaints, not soft bounces or deliveries', () => {
    expect(
      suppressionFrom(
        JSON.stringify({
          notificationType: 'Bounce',
          bounce: {
            bounceType: 'Permanent',
            bounceSubType: 'NoEmail',
            bouncedRecipients: [{ emailAddress: 'Ada <ADA@Example.org>' }],
          },
        }),
      ),
    ).toEqual({
      emails: ['ada@example.org'],
      reason: 'BOUNCE',
      detail: 'NoEmail',
    });
    expect(
      suppressionFrom(
        JSON.stringify({
          eventType: 'Complaint',
          complaint: {
            complaintFeedbackType: 'abuse',
            complainedRecipients: [{ emailAddress: 'tobi@example.org' }],
          },
        }),
      ),
    ).toEqual({
      emails: ['tobi@example.org'],
      reason: 'COMPLAINT',
      detail: 'abuse',
    });
    expect(
      suppressionFrom(
        JSON.stringify({
          notificationType: 'Bounce',
          bounce: {
            bounceType: 'Transient',
            bouncedRecipients: [{ emailAddress: 'a@b.c' }],
          },
        }),
      ),
    ).toBeNull();
    expect(suppressionFrom('{"notificationType":"Delivery"}')).toBeNull();
    expect(suppressionFrom('nope')).toBeNull();
  });

  it('normalises addresses', () => {
    expect(normaliseEmail(' A@B.Org ')).toBe('a@b.org');
  });
});

describe('EmailSuppressionService', () => {
  function setup(existing: { reason: 'BOUNCE' | 'COMPLAINT' } | null) {
    const prisma = {
      emailSuppression: {
        findUnique: vi.fn().mockResolvedValue(existing),
        upsert: vi.fn(),
      },
    };
    return {
      prisma,
      service: new EmailSuppressionService(prisma as unknown as PrismaService),
    };
  }

  it('blocks everything after a bounce, and all but sign-in mail after a complaint', async () => {
    const bounced = setup({ reason: 'BOUNCE' }).service;
    await expect(bounced.blocks('A@b.c', 'general')).resolves.toBe(true);
    await expect(bounced.blocks('a@b.c', 'auth')).resolves.toBe(true);
    const complained = setup({ reason: 'COMPLAINT' }).service;
    await expect(complained.blocks('a@b.c', 'general')).resolves.toBe(true);
    await expect(complained.blocks('a@b.c', 'auth')).resolves.toBe(false);
    await expect(setup(null).service.blocks('a@b.c', 'general')).resolves.toBe(
      false,
    );
  });

  it('never downgrades a bounce to a complaint', async () => {
    const { service, prisma } = setup({ reason: 'BOUNCE' });
    await service.record({
      emails: ['a@b.c'],
      reason: 'COMPLAINT',
      detail: null,
    });
    expect(prisma.emailSuppression.upsert).not.toHaveBeenCalled();
    const fresh = setup({ reason: 'COMPLAINT' });
    await fresh.service.record({
      emails: ['a@b.c'],
      reason: 'BOUNCE',
      detail: 'General',
    });
    expect(fresh.prisma.emailSuppression.upsert).toHaveBeenCalledOnce();
  });
});
