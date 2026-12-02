import { describe, expect, it } from 'vitest';
import { buildCalendar, escapeText, fold } from './ics';

describe('ics', () => {
  it('escapes text and folds long lines at 75 octets', () => {
    expect(escapeText('Tea, cake; and\nchat \\ more')).toBe(
      'Tea\\, cake\\; and\\nchat \\\\ more',
    );
    const folded = fold(`SUMMARY:${'é'.repeat(60)}`);
    for (const line of folded.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'é'.repeat(60)}`);
  });

  it('writes timed repeating events with their timezone and skipped dates', () => {
    const text = buildCalendar(
      'Oasis of Life',
      [
        {
          uid: 'event-1@oasis-of-life',
          title: 'Sunday service',
          date: '2026-12-06',
          time: '09:00',
          timezone: 'Europe/London',
          durationMinutes: 105,
          location: '118-120 Lodge Road',
          url: 'https://church.example/events/1',
          rrule: 'FREQ=WEEKLY',
          exdates: ['2026-12-27'],
        },
        {
          uid: 'event-2@oasis-of-life',
          title: 'Christmas outreach',
          date: '2026-12-19',
          time: null,
          timezone: 'Europe/London',
          durationMinutes: 60,
        },
      ],
      new Date('2026-12-01T10:00:00Z'),
    );
    expect(text).toContain('DTSTART;TZID=Europe/London:20261206T090000\r\n');
    expect(text).toContain('DURATION:PT105M\r\n');
    expect(text).toContain('RRULE:FREQ=WEEKLY\r\n');
    expect(text).toContain('EXDATE;TZID=Europe/London:20261227T090000\r\n');
    expect(text).toContain('DTSTART;VALUE=DATE:20261219\r\n');
    expect(text).toContain('DTSTAMP:20261201T100000Z\r\n');
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('writes an all-day event over several days with an end the day after its last day', () => {
    const text = buildCalendar(
      'Oasis of Life',
      [
        {
          uid: 'event-3@oasis-of-life',
          title: 'Holy Ghost Convention',
          date: '2026-12-30',
          time: null,
          timezone: 'Europe/London',
          durationMinutes: 60,
          endDate: '2027-01-01',
        },
      ],
      new Date('2026-12-01T10:00:00Z'),
    );
    expect(text).toContain('DTSTART;VALUE=DATE:20261230');
    expect(text).toContain('DTEND;VALUE=DATE:20270102');
    expect(text).not.toContain('DURATION:P1D');
  });
});
