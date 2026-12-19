import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { MessagingService } from '../messaging/messaging.service';
import {
  NewcomerThanksService,
  newcomerThanks,
  thanksDue,
} from './newcomer-thanks.service';

// 13 December 2026 is a Sunday. In December the UK is on GMT.
const SUNDAY_6PM = new Date('2026-12-13T18:00:00Z');

function setup(
  people = [{ id: 'n1', firstName: 'Grace', email: 'grace@example.com' }],
) {
  const send = vi.fn().mockResolvedValue(undefined);
  const prisma = {
    newcomer: {
      findMany: vi.fn().mockResolvedValue(people),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const messaging = { prepare: vi.fn().mockResolvedValue(send) };
  const service = new NewcomerThanksService(
    prisma as unknown as PrismaService,
    messaging as unknown as MessagingService,
  );
  return { service, send, prisma, messaging };
}

afterEach(() => {
  delete process.env.FRONTEND_URL;
});

describe('thanksDue', () => {
  it('is due on Sundays from 6pm UK time only', () => {
    expect(thanksDue(SUNDAY_6PM)).toBe(true);
    expect(thanksDue(new Date('2026-12-13T23:50:00Z'))).toBe(true);
    expect(thanksDue(new Date('2026-12-13T17:59:00Z'))).toBe(false);
    expect(thanksDue(new Date('2026-12-14T18:00:00Z'))).toBe(false);
    // British Summer Time: 6pm in London is 5pm UTC.
    expect(thanksDue(new Date('2027-06-13T17:00:00Z'))).toBe(true);
    expect(thanksDue(new Date('2027-06-13T16:59:00Z'))).toBe(false);
  });
});

describe('NewcomerThanksService', () => {
  it('does nothing outside Sunday evening', async () => {
    const { service, prisma } = setup();
    await service.sendDue(new Date('2026-12-12T18:00:00Z'));
    expect(prisma.newcomer.findMany).not.toHaveBeenCalled();
  });

  it("thanks the week's visitors with an email address, once each", async () => {
    const { service, send, prisma } = setup();
    await service.sendDue(SUNDAY_6PM);
    const where = {
      thankedAt: null,
      email: { not: null },
      status: { not: 'NOT_INTERESTED' },
      createdAt: {
        gte: new Date('2026-12-06T18:00:00Z'),
        lte: SUNDAY_6PM,
      },
    };
    expect(prisma.newcomer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where }),
    );
    expect(prisma.newcomer.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', ...where },
      data: { thankedAt: SUNDAY_6PM },
    });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'grace@example.com',
        subject: 'Thank you for joining us at Oasis of Life',
      }),
    );
  });

  it('skips anyone another server already thanked, and carries on after a failure', async () => {
    const { service, send, prisma } = setup([
      { id: 'n1', firstName: 'A', email: 'a@example.com' },
      { id: 'n2', firstName: 'B', email: 'b@example.com' },
      { id: 'n3', firstName: 'C', email: 'c@example.com' },
    ]);
    prisma.newcomer.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValue({ count: 1 });
    send.mockRejectedValueOnce(new Error('provider down'));
    await service.sendDue(SUNDAY_6PM);
    expect(send.mock.calls.map(([message]) => message.to)).toEqual([
      'b@example.com',
      'c@example.com',
    ]);
  });

  it('does not set up email when nobody is due', async () => {
    const { service, messaging } = setup([]);
    await service.sendDue(SUNDAY_6PM);
    expect(messaging.prepare).not.toHaveBeenCalled();
  });
});

describe('newcomerThanks', () => {
  it('thanks them by name, with links to what next and the privacy policy, but no Oasis Connect invitation', () => {
    process.env.FRONTEND_URL = 'https://oasis.example';
    const message = newcomerThanks('Grace', 'grace@example.com');
    expect(message.text).toContain('Thank you for joining us, Grace!');
    expect(message.text).toContain('https://oasis.example/new');
    expect(message.text).not.toContain('/signup');
    expect(message.html).not.toContain('Oasis Connect');
    expect(message.html).toContain("href='https://oasis.example/privacy'");
    expect(message.html).toContain('just reply and let us know');
  });

  it('leaves out links when the website address is not set, and escapes names', () => {
    const message = newcomerThanks('<i>Eve</i>', 'eve@example.com');
    expect(message.text).not.toContain('https://');
    expect(message.html).not.toContain('<i>Eve</i>');
  });
});
