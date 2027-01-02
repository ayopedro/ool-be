import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { CalendarService } from '../calendar/calendar.service';
import type { AppConfig } from '../config/configuration';
import type { PrismaService } from '../database/prisma.service';
import type { MessagingService } from '../messaging/messaging.service';
import {
  MemberEmailsService,
  summaryDue,
  ukClock,
} from './member-emails.service';

const MEMBER = '11111111-1111-4111-8111-111111111111';
const settings = {
  summaryEnabled: true,
  summaryDay: 6,
  summaryTime: '18:00',
  remindersEnabled: true,
};

function setup() {
  const send = vi.fn().mockResolvedValue(undefined);
  const prisma = {
    memberEmailSettings: {
      findUnique: vi.fn().mockResolvedValue(settings),
      upsert: vi.fn(),
    },
    member: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: MEMBER,
          userId: 'u1',
          firstName: 'Grace',
          user: { email: 'grace@example.com' },
        },
      ]),
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    announcement: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'a1',
          title: 'Harvest Sunday',
          body: 'Bring a gift for the food bank.',
        },
      ]),
    },
    eventReminder: {
      findMany: vi.fn().mockResolvedValue([{ eventId: 'e1' }]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    event: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'e1',
        title: 'Choir rehearsal',
        date: '2026-12-12',
        endDate: null,
        times: '7pm',
        location: 'Main hall',
        description: null,
        status: 'PUBLISHED',
        sendReminder: true,
        repeat: null,
        departmentId: 'd1',
        groupId: null,
        department: { name: 'Choir' },
        group: null,
      }),
    },
  };
  const calendar = {
    items: vi.fn().mockResolvedValue([
      {
        id: 'event-e1-2026-12-12',
        kind: 'event',
        date: '2026-12-12',
        title: 'Choir rehearsal',
        time: '7pm',
        location: 'Main hall',
        path: '/events/e1',
        host: null,
        repeats: false,
      },
      {
        id: 'event-e1-2026-12-13',
        kind: 'event',
        date: '2026-12-13',
        title: 'Choir rehearsal',
        time: '7pm',
        location: 'Main hall',
        path: '/events/e1',
        host: null,
        repeats: false,
      },
      {
        id: 'duty-1',
        kind: 'duty',
        date: '2026-12-13',
        title: 'Ushering',
        time: null,
        location: null,
        path: '/portal',
        host: null,
        repeats: false,
      },
    ]),
    eventsIcs: vi.fn().mockResolvedValue('BEGIN:VCALENDAR\r\nEND:VCALENDAR'),
  };
  const config = { get: vi.fn().mockReturnValue('s'.repeat(40)) };
  const service = new MemberEmailsService(
    prisma as unknown as PrismaService,
    { prepare: vi.fn().mockResolvedValue(send) } as unknown as MessagingService,
    calendar as unknown as CalendarService,
    config as unknown as ConfigService<AppConfig, true>,
  );
  return { service, prisma, calendar, send };
}

describe('member emails', () => {
  it('sends the summary on the chosen day from the chosen time, in UK time', () => {
    // Saturday 12 December 2026, 17:59 and 18:00 in winter (UK = UTC).
    expect(summaryDue(settings, new Date('2026-12-12T17:59:00Z'))).toBeNull();
    expect(summaryDue(settings, new Date('2026-12-12T18:00:00Z'))).toBe(
      '2026-12-12',
    );
    expect(summaryDue(settings, new Date('2026-12-13T18:00:00Z'))).toBeNull();
    expect(
      summaryDue(
        { ...settings, summaryEnabled: false },
        new Date('2026-12-12T19:00:00Z'),
      ),
    ).toBeNull();
    // Summer: 18:00 in the UK is 17:00 UTC.
    expect(ukClock(new Date('2026-07-11T17:00:00Z'))).toEqual({
      date: '2026-07-11',
      day: 6,
      time: '18:00',
    });
  });

  it('turns one kind of email off from a signed link, and refuses changed links', async () => {
    const { service, prisma } = setup();
    const token = service.unsubscribeToken(MEMBER, 'summary');
    await expect(service.unsubscribe(token)).resolves.toEqual({
      unsubscribed: 'summary',
    });
    expect(prisma.member.updateMany).toHaveBeenCalledWith({
      where: { id: MEMBER },
      data: { emailWeeklySummary: false },
    });
    await expect(
      service.unsubscribe(token.replace('.s.', '.r.')),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.unsubscribe(`${MEMBER}.s.${'0'.repeat(64)}`),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('greets with their title, and skips members who turned emails off', async () => {
    const { service, prisma, send } = setup();
    prisma.member.findMany.mockResolvedValue([
      {
        id: MEMBER,
        userId: 'u1',
        firstName: 'David',
        title: 'Deacon',
        addressByTitle: true,
        user: { email: 'david@example.com' },
      },
    ]);
    await service.sendDueSummaries(new Date('2026-12-12T18:05:00Z'));
    expect(prisma.member.findMany.mock.calls[0][0].where).toMatchObject({
      emailsPaused: false,
      emailWeeklySummary: true,
    });
    expect(send.mock.calls[0][0].text).toContain('Hello Deacon David');
  });

  it('turns all emails off and on, keeping the choice for each', async () => {
    const { service, prisma } = setup();
    prisma.member.findUnique.mockResolvedValue({
      emailsPaused: true,
      emailWeeklySummary: true,
      emailEventReminders: false,
    });
    const result = await service.savePreferences('u1', { emailsOn: false });
    expect(prisma.member.updateMany.mock.calls[0][0].data).toEqual({
      emailsPaused: true,
    });
    expect(result).toMatchObject({ emailsOn: false, weeklySummary: true });
  });

  it('claims each member before sending, and sends their week with a calendar file', async () => {
    const { service, prisma, send, calendar } = setup();
    await service.sendDueSummaries(new Date('2026-12-12T18:05:00Z'));
    expect(prisma.member.updateMany.mock.calls[0][0].data).toEqual({
      summarySentOn: '2026-12-12',
    });
    expect(calendar.items).toHaveBeenCalledWith(
      '2026-12-12',
      '2026-12-18',
      'u1',
    );
    expect(calendar.eventsIcs).toHaveBeenCalledWith(['e1'], expect.any(Date));
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('grace@example.com');
    // A multi-day event is listed once; duties and announcements are included.
    expect(message.text.match(/Choir rehearsal/g)).toHaveLength(1);
    expect(message.text).toContain('Ushering');
    expect(message.text).toContain('Harvest Sunday');
    expect(message.attachments[0]).toMatchObject({ filename: 'this-week.ics' });

    // Another server got there first: nothing is sent twice.
    prisma.member.updateMany.mockResolvedValue({ count: 0 });
    send.mockClear();
    await service.sendDueSummaries(new Date('2026-12-12T18:06:00Z'));
    expect(send).not.toHaveBeenCalled();
  });

  it('emails a department event reminder to its members who opted in, once', async () => {
    const { service, prisma, send } = setup();
    await service.sendDueReminders(new Date('2026-12-11T19:00:00Z'));
    expect(prisma.member.findMany.mock.calls[0][0].where).toMatchObject({
      emailsPaused: false,
      emailEventReminders: true,
      departments: { some: { departmentId: 'd1' } },
      user: { emailVerified: true, isSuspended: false },
    });
    expect(send.mock.calls[0][0]).toMatchObject({
      subject: 'Reminder: Choir rehearsal, Sat 12 Dec · 7pm',
      attachments: [expect.objectContaining({ filename: 'event.ics' })],
    });

    // Paused by an admin: the reminder is claimed but not emailed.
    prisma.memberEmailSettings.findUnique.mockResolvedValue({
      ...settings,
      remindersEnabled: false,
    });
    send.mockClear();
    await service.sendDueReminders(new Date());
    expect(send).not.toHaveBeenCalled();
  });
});
