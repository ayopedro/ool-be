import {
  DEFAULT_CHURCH_PROFILE,
  presentProfile,
  type ChurchProfile,
} from '../church-settings/church-profile';

/** What every email's frame says about the church. */
export type EmailChurch = {
  name: string;
  formalName: string;
  address: string;
  contact: string;
  services: { label: string; times: string }[];
  where: string | null;
};

let current: ChurchProfile = presentProfile(null, DEFAULT_CHURCH_PROFILE.phone);

/** Called by ChurchProfileService whenever it loads or saves the profile. */
export function setEmailChurch(profile: ChurchProfile) {
  current = profile;
}

/** "9:00am - 10:45am" → "9:00am": emails list start times only. */
function start(time: string) {
  return time.split(/\s+[-–]\s+/)[0];
}

/** "Sunday Services" already says the day; "Prayer Hour" gets "· Fridays". */
function label(name: string, day: string) {
  const stem = day.replace(/s$/i, '').toLowerCase();
  return !stem || name.toLowerCase().includes(stem) ? name : `${name} · ${day}`;
}

export function emailChurch(profile: ChurchProfile = current): EmailChurch {
  const place = profile.venueName
    ? `${profile.venueName}, ${profile.streetAddress}`
    : profile.streetAddress;
  const online = profile.services.some((service) => service.online);
  return {
    name: profile.name,
    formalName: profile.formalName,
    address: profile.address,
    contact: [profile.phone, profile.email].filter(Boolean).join(' · '),
    services: profile.services.map((service) => ({
      label: label(service.name, service.day),
      times: service.times.map(start).join(' & '),
    })),
    where: profile.services.length
      ? `At ${place}${online ? ', or online on our livestream' : ''}.`
      : null,
  };
}
