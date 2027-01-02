import type { Prisma } from '../generated/prisma/client';

/**
 * The parts of a name search. Hyphens and apostrophes count as breaks like spaces, so "Carter
 * Hughes" finds "Carter-Hughes" and "O'Brien" finds "O’Brien".
 */
export function searchParts(term: string) {
  return term.split(/[\s\-‐‑–—'’‘`]+/u).filter(Boolean);
}

/** Every part must be in the first or last name; admins can also search by email. */
export function searchWhere(
  search: string | undefined,
  admin: boolean,
): Prisma.MemberWhereInput {
  const term = search?.trim();
  if (!term) return {};
  const parts = searchParts(term);
  return {
    OR: [
      ...(parts.length
        ? [
            {
              AND: parts.map((part) => ({
                OR: [
                  {
                    firstName: { contains: part, mode: 'insensitive' as const },
                  },
                  {
                    lastName: { contains: part, mode: 'insensitive' as const },
                  },
                ],
              })),
            },
          ]
        : []),
      ...(admin
        ? [
            {
              user: { email: { contains: term, mode: 'insensitive' as const } },
            },
          ]
        : []),
    ],
  };
}
