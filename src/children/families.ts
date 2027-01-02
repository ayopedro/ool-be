import type { PrismaService } from '../database/prisma.service';
import { memberName, memberNameSelect } from '../members/member-name';
import {
  childSelect,
  presentChild,
  type PresentedChild,
} from './child-present';
import { byAge } from './children.service';

type Prisma = Pick<PrismaService, 'member' | 'child'>;

export type Family = {
  /** Stable while the family is: its first parent's member id, or the child's id. */
  id: string;
  /**
   * "Carter family", or "Carter & Hughes family" (A to Z) when the parents' surnames differ. A
   * surname already part of a double-barrelled one is left out: Carter and Shaw-Carter make the
   * "Shaw-Carter family".
   */
  name: string;
  /** memberId is null for a spouse without an account, named by the member who added them. */
  parents: {
    memberId: string | null;
    name: string;
    photoUrl: string | null;
    hasAccount: boolean;
  }[];
  children: PresentedChild[];
};

const nameParts = (surname: string) =>
  surname
    .toLowerCase()
    .split(/[\s\-‐‑–—]+/u)
    .filter(Boolean);

/**
 * The surnames a family is named by, A to Z, each once. One whose every part is in another, longer
 * surname is left out, so Carter and Shaw-Carter give just Shaw-Carter.
 */
export function familySurnames(lastNames: string[]) {
  const unique = [
    ...new Map(
      lastNames
        .map((name) => name.trim())
        .filter(Boolean)
        .map((name) => [name.toLowerCase(), name]),
    ).values(),
  ];
  return unique
    .filter((name) => {
      const parts = nameParts(name);
      return !unique.some((other) => {
        if (other === name) return false;
        const otherParts = nameParts(other);
        return (
          otherParts.length > parts.length &&
          parts.every((part) => otherParts.includes(part))
        );
      });
    })
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Families as admins see them: everyone joined by a confirmed spouse link or a child they both
 * look after, with those children. Couples without children and single parents count too.
 * Worked out in memory: a church has hundreds of families, not millions.
 */
export async function families(
  prisma: Prisma,
  now = new Date(),
): Promise<Family[]> {
  const [members, children] = await Promise.all([
    prisma.member.findMany({
      where: {
        user: { deletedAt: null },
        OR: [
          { spouseId: { not: null } },
          { spouseFirstName: { not: null } },
          { children: { some: {} } },
        ],
      },
      select: {
        id: true,
        ...memberNameSelect,
        photoUrl: true,
        spouseId: true,
        spouseFirstName: true,
        spouseLastName: true,
      },
    }),
    prisma.child.findMany({ select: childSelect }),
  ]);
  const known = new Map(members.map((member) => [member.id, member]));

  // Union-find over members: spouses and a child's guardians join one family.
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    const up = parent.get(id) ?? id;
    if (up === id) return id;
    const top = root(up);
    parent.set(id, top);
    return top;
  };
  const join = (a: string, b: string) => {
    const [ra, rb] = [root(a), root(b)];
    if (ra !== rb) parent.set(rb, ra);
  };
  for (const member of members)
    if (member.spouseId && known.has(member.spouseId))
      join(member.id, member.spouseId);
  for (const child of children) {
    const ids = child.guardians
      .map(({ member }) => member.id)
      .filter((id) => known.has(id));
    for (const id of ids.slice(1)) join(ids[0], id);
  }

  const groups = new Map<
    string,
    { parents: typeof members; children: typeof children }
  >();
  const group = (key: string) => {
    let found = groups.get(key);
    if (!found) groups.set(key, (found = { parents: [], children: [] }));
    return found;
  };
  for (const member of members) group(root(member.id)).parents.push(member);
  for (const child of children) {
    const first = child.guardians.find(({ member }) => known.has(member.id));
    // A child whose parents have all left stays listed, on their own.
    group(first ? root(first.member.id) : child.id).children.push(child);
  }

  return [...groups.entries()]
    .map(([key, found]) => {
      const members = [...found.parents].sort((a, b) =>
        a.firstName.localeCompare(b.firstName),
      );
      // Spouses without an account, named by whoever added them.
      const unlisted = members.flatMap((member) =>
        !member.spouseId && member.spouseFirstName && member.spouseLastName
          ? [
              {
                id: null,
                firstName: member.spouseFirstName,
                lastName: member.spouseLastName,
              },
            ]
          : [],
      );
      const parents = [
        ...members.map((member) => ({ ...member, account: true })),
        ...unlisted.map((spouse) => ({ ...spouse, account: false })),
      ].sort((a, b) => a.firstName.localeCompare(b.firstName));
      const surnames = familySurnames(
        (parents.length ? parents : found.children).map((p) => p.lastName),
      );
      return {
        id: members[0]?.id ?? key,
        name: `${surnames.join(' & ')} family`,
        parents: parents.map((parent) =>
          parent.account && 'photoUrl' in parent
            ? {
                memberId: parent.id,
                name: memberName(parent),
                photoUrl: parent.photoUrl,
                hasAccount: true,
              }
            : {
                memberId: null,
                name: `${parent.firstName} ${parent.lastName}`,
                photoUrl: null,
                hasAccount: false,
              },
        ),
        children: found.children
          .map((child) => presentChild(child, now))
          .sort(byAge),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Families with a parent or child whose name contains `search`. */
export function matchFamilies(list: Family[], search?: string) {
  const term = search?.trim().toLowerCase();
  if (!term) return list;
  return list.filter((family) =>
    [family.name, ...family.parents.map((p) => p.name)]
      .concat(family.children.map((child) => child.name))
      .some((name) => name.toLowerCase().includes(term)),
  );
}
