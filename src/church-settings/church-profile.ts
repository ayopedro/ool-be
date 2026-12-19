/** One regular service, as the website lists it and emails summarise it. */
export type ChurchService = {
  name: string;
  day: string;
  /** Each sitting, e.g. "9:00am - 10:45am". */
  times: string[];
  /** It's also livestreamed. */
  online: boolean;
  /** Anything unusual, e.g. "Not on the first Sunday of the month". */
  note: string | null;
};

export type ChurchProfile = {
  name: string;
  formalName: string;
  venueName: string | null;
  streetAddress: string;
  town: string;
  postcode: string;
  email: string | null;
  phone: string | null;
  mapUrl: string;
  foundedYear: number | null;
  services: ChurchService[];
  /** "Oasis of Life Centre, 118-120 Lodge Road, Southampton SO14 6QS" */
  address: string;
};

/** What the website and emails said before the profile could be changed. */
export const DEFAULT_CHURCH_PROFILE = {
  name: 'Oasis of Life',
  formalName: 'RCCG Oasis of Life',
  venueName: 'Oasis of Life Centre',
  streetAddress: '118-120 Lodge Road',
  town: 'Southampton',
  postcode: 'SO14 6QS',
  email: 'info@rccgsouthampton.org',
  phone: '+44 (0) 2382 549777',
  mapUrl: null as string | null,
  foundedYear: 2006 as number | null,
  services: [
    {
      name: 'Sunday Services',
      day: 'Sundays',
      times: ['9:00am - 10:45am', '11:00am - 1:00pm'],
      online: true,
      note: null,
    },
    {
      name: 'Midweek Service',
      day: 'Wednesdays',
      times: ['7:00pm - 8:00pm'],
      online: true,
      note: null,
    },
    {
      name: 'Prayer Hour',
      day: 'Fridays',
      times: ['6:00pm - 7:00pm'],
      online: true,
      note: null,
    },
  ] as ChurchService[],
};

/** The profile as stored (the phone lives with the other church settings). */
export type StoredProfile = {
  name: string;
  formalName: string;
  venueName: string | null;
  streetAddress: string;
  town: string;
  postcode: string;
  email: string | null;
  mapUrl: string | null;
  foundedYear: number | null;
  services: unknown;
};

/** Services as stored, keeping only well-formed ones. */
export function readServices(value: unknown): ChurchService[] {
  if (!Array.isArray(value)) return [];
  const text = (item: Record<string, unknown>, key: string) =>
    typeof item[key] === 'string' ? item[key].trim() : '';
  return value
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null,
    )
    .map((item) => ({
      name: text(item, 'name'),
      day: text(item, 'day'),
      times: Array.isArray(item.times)
        ? item.times
            .filter((time): time is string => typeof time === 'string')
            .map((time) => time.trim())
            .filter(Boolean)
        : [],
      online: item.online === true,
      note: text(item, 'note') || null,
    }))
    .filter((service) => service.name);
}

/** The whole address on one line. */
export function addressLine(
  profile: Pick<
    StoredProfile,
    'venueName' | 'streetAddress' | 'town' | 'postcode'
  >,
) {
  return [
    profile.venueName,
    profile.streetAddress,
    `${profile.town} ${profile.postcode}`.trim(),
  ]
    .filter(Boolean)
    .join(', ');
}

/** The profile everyone sees: the stored one (or the defaults) with the church phone. */
export function presentProfile(
  stored: StoredProfile | null,
  churchPhone: string | null | undefined,
): ChurchProfile {
  const base: StoredProfile = stored ?? DEFAULT_CHURCH_PROFILE;
  const address = addressLine(base);
  return {
    name: base.name,
    formalName: base.formalName,
    venueName: base.venueName,
    streetAddress: base.streetAddress,
    town: base.town,
    postcode: base.postcode,
    email: base.email,
    phone: churchPhone || DEFAULT_CHURCH_PROFILE.phone,
    mapUrl:
      base.mapUrl ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
    foundedYear: base.foundedYear,
    services: stored
      ? readServices(stored.services)
      : DEFAULT_CHURCH_PROFILE.services,
    address,
  };
}
