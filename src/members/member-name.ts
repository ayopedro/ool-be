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

/** "Deacon Ade Okafor" for members who chose to be addressed by their title, else "Ade Okafor". */
export function memberName(member: NamedMember) {
  const name = `${member.firstName} ${member.lastName}`.trim();
  return member.addressByTitle && member.title
    ? `${member.title} ${name}`
    : name;
}

/** Letters, spaces, dots, apostrophes and hyphens, up to 30 characters. */
export const TITLE_PATTERN = /^[\p{L}][\p{L} .'’-]{0,29}$/u;
