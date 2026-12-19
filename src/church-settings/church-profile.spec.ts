import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHURCH_PROFILE,
  presentProfile,
  readServices,
} from './church-profile';
import { emailChurch } from '../messaging/email-church';

const stored = {
  ...DEFAULT_CHURCH_PROFILE,
  services: DEFAULT_CHURCH_PROFILE.services as unknown,
};

describe('church profile', () => {
  it('falls back to the details the site always showed', () => {
    const profile = presentProfile(null, null);
    expect(profile.address).toBe(
      'Oasis of Life Centre, 118-120 Lodge Road, Southampton SO14 6QS',
    );
    expect(profile.phone).toBe(DEFAULT_CHURCH_PROFILE.phone);
    expect(profile.services).toHaveLength(3);
    expect(profile.mapUrl).toContain(encodeURIComponent(profile.address));
  });

  it('uses the church phone setting and a saved map link', () => {
    const profile = presentProfile(
      { ...stored, mapUrl: 'https://maps.example/x', venueName: null },
      '023 8000 0000',
    );
    expect(profile.phone).toBe('023 8000 0000');
    expect(profile.mapUrl).toBe('https://maps.example/x');
    expect(profile.address).toBe('118-120 Lodge Road, Southampton SO14 6QS');
  });

  it('keeps only well-formed services', () => {
    expect(
      readServices([
        { name: ' Vigil ', day: 'Last Friday', times: ['10pm', 3, ' '] },
        { day: 'Mondays' },
        'nonsense',
      ]),
    ).toEqual([
      {
        name: 'Vigil',
        day: 'Last Friday',
        times: ['10pm'],
        online: false,
        note: null,
      },
    ]);
    expect(readServices(null)).toEqual([]);
  });
});

describe('email church details', () => {
  it('says where the church meets instead of "church premises"', () => {
    const church = emailChurch(presentProfile(null, null));
    expect(church.where).toBe(
      'At Oasis of Life Centre, 118-120 Lodge Road, or online on our livestream.',
    );
    expect(church.services).toEqual([
      { label: 'Sunday Services', times: '9:00am & 11:00am' },
      { label: 'Midweek Service · Wednesdays', times: '7:00pm' },
      { label: 'Prayer Hour · Fridays', times: '6:00pm' },
    ]);
    expect(church.contact).toBe(
      '+44 (0) 2382 549777 · info@rccgsouthampton.org',
    );
  });

  it('leaves out the livestream when no service is online, and the box when there are none', () => {
    const offline = presentProfile(
      {
        ...stored,
        venueName: null,
        services: [
          { name: 'Vigil', day: 'Fridays', times: ['10pm'], online: false },
        ],
      },
      null,
    );
    expect(emailChurch(offline).where).toBe('At 118-120 Lodge Road.');
    expect(
      emailChurch(presentProfile({ ...stored, services: [] }, null)).where,
    ).toBeNull();
  });
});
