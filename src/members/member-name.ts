/** What every query that shows a member's name selects. */
export const memberNameSelect = {
  firstName: true,
  lastName: true,
  title: true,
  addressByTitle: true,
} as const;

export type NamedMember = {
  firstName: string;
  lastName: string;
  title: string | null;
  addressByTitle: boolean;
};

/** "Deacon David Matthews" for members who chose to be addressed by their title, else "David Matthews". */
export function memberName(member: NamedMember) {
  const name = `${member.firstName} ${member.lastName}`.trim();
  return member.addressByTitle && member.title
    ? `${member.title} ${name}`
    : name;
}

/** The titles members choose from. The website and app offer the same list. */
export const MEMBER_TITLES = [
  'Mr',
  'Mrs',
  'Miss',
  'Ms',
  'Dr',
  'Prof',
  'Rev',
  'Pastor',
  'Deacon',
  'Deaconess',
  'Elder',
  'Evangelist',
  'Minister',
] as const;
