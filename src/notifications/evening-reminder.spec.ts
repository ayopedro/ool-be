import { describe, expect, it } from 'vitest';
import { eveningBefore } from './notifications.service';

describe('reminders for events without a start time', () => {
  it('are due from 6pm UK time the evening before', () => {
    // 17:59 in winter (UTC): not yet.
    expect(eveningBefore(new Date('2026-12-13T17:59:00Z'))).toBeNull();
    expect(eveningBefore(new Date('2026-12-13T18:00:00Z'))).toBe('2026-12-14');
    // 18:30 in summer is 17:30 UTC.
    expect(eveningBefore(new Date('2026-07-10T17:30:00Z'))).toBe('2026-07-11');
    // New Year's Eve rolls into the new year.
    expect(eveningBefore(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });
});
