import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import {
  chosenFamilyName,
  families,
  familyNameOptions,
  familySurnames,
  matchFamilies,
} from './families';

const member = (
  id: string,
  firstName: string,
  lastName: string,
  spouseId: string | null = null,
) => ({
  id,
  firstName,
  lastName,
  title: null,
  addressByTitle: false,
  photoUrl: null,
  spouseId,
  spouseFirstName: null as string | null,
  spouseLastName: null as string | null,
});

const child = (id: string, firstName: string, guardianIds: string[]) => ({
  id,
  firstName,
  lastName: 'Carter',
  birthMonth: 5,
  birthDay: 14,
  ageBand: 'AGE_5_10',
  ageBandSetOn: new Date('2026-12-12T00:00:00Z'),
  birthdayShared: false,
  member: null,
  guardians: guardianIds.map((id) => ({
    member: { id, firstName: 'x', lastName: 'y' },
  })),
});

function prisma(members: unknown[], children: unknown[]) {
  return {
    member: { findMany: vi.fn().mockResolvedValue(members) },
    child: { findMany: vi.fn().mockResolvedValue(children) },
  } as unknown as PrismaService;
}

describe('families', () => {
  const now = new Date('2026-12-12T10:00:00Z');

  it('joins spouses and the parents of a child into one family, with the children', async () => {
    const list = await families(
      prisma(
        [
          member('mary', 'Mary', 'Carter', 'john'),
          member('john', 'John', 'Carter', 'mary'),
          member('ruth', 'Ruth', 'Hughes'),
          member('paul', 'Paul', 'Adams', 'lydia'),
          member('lydia', 'Lydia', 'Brown', 'paul'),
        ],
        [
          child('c1', 'Timothy', ['mary', 'john']),
          child('c2', 'Hannah', ['ruth']),
        ],
      ),
      now,
    );
    expect(
      list.map((family) => ({
        name: family.name,
        parents: family.parents.map((p) => p.name),
        children: family.children.map((c) => c.firstName),
      })),
    ).toEqual([
      // A couple without children, with different surnames.
      {
        name: 'Adams & Brown family',
        parents: ['Lydia Brown', 'Paul Adams'],
        children: [],
      },
      {
        name: 'Carter family',
        parents: ['John Carter', 'Mary Carter'],
        children: ['Timothy'],
      },
      // A single parent.
      { name: 'Hughes family', parents: ['Ruth Hughes'], children: ['Hannah'] },
    ]);
  });

  it('joins families through a child even without a spouse link', async () => {
    const list = await families(
      prisma(
        [
          member('mary', 'Mary', 'Carter'),
          member('joseph', 'Joseph', 'Hughes'),
        ],
        [child('c1', 'Timothy', ['mary', 'joseph'])],
      ),
      now,
    );
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('Carter & Hughes family');
  });

  it('finds a family by any parent or child name', async () => {
    const list = await families(
      prisma(
        [member('mary', 'Mary', 'Carter'), member('ruth', 'Ruth', 'Hughes')],
        [child('c1', 'Timothy', ['mary'])],
      ),
      now,
    );
    expect(matchFamilies(list, 'tim').map((f) => f.name)).toEqual([
      'Carter family',
    ]);
    expect(matchFamilies(list, 'RUTH').map((f) => f.name)).toEqual([
      'Hughes family',
    ]);
  });

  it('shows a spouse without an account, as the member named them', async () => {
    const list = await families(
      prisma(
        [
          {
            ...member('ruth', 'Ruth', 'Hughes'),
            spouseFirstName: 'Boaz',
            spouseLastName: 'Hughes',
          },
        ],
        [],
      ),
      now,
    );
    expect(list[0]).toMatchObject({
      name: 'Hughes family',
      parents: [
        { memberId: null, name: 'Boaz Hughes', hasAccount: false },
        { memberId: 'ruth', name: 'Ruth Hughes', hasAccount: true },
      ],
    });
  });
});

describe('familySurnames', () => {
  it('names a family once by a surname shared in a double-barrelled one', () => {
    expect(familySurnames(['Carter', 'Shaw-Carter'])).toEqual(['Shaw-Carter']);
    expect(familySurnames(['Shaw-Carter', 'Carter', 'Shaw-Carter'])).toEqual([
      'Shaw-Carter',
    ]);
    expect(familySurnames(['carter', 'Shaw - Carter'])).toEqual([
      'Shaw - Carter',
    ]);
  });

  it('keeps different surnames, A to Z, each once', () => {
    expect(familySurnames(['Hughes', 'Carter', 'Carter'])).toEqual([
      'Carter',
      'Hughes',
    ]);
    expect(familySurnames(['Carter', 'Carterton'])).toEqual([
      'Carter',
      'Carterton',
    ]);
    expect(familySurnames(['Carter-Shaw', 'Shaw-Carter'])).toEqual([
      'Carter-Shaw',
      'Shaw-Carter',
    ]);
  });
});

describe('chosen family names', () => {
  it('offers each surname and both together', () => {
    expect(familyNameOptions(['Shaw-Carter', 'Carter'])).toEqual([
      'Carter',
      'Shaw-Carter',
      'Carter & Shaw-Carter',
    ]);
    expect(familyNameOptions(['Carter', 'carter'])).toEqual(['Carter']);
  });

  it('uses a choice only while their surnames still allow it', () => {
    expect(chosenFamilyName(['Carter'], ['Carter', 'Shaw-Carter'])).toBe(
      'Carter',
    );
    expect(chosenFamilyName(['Hughes'], ['Carter', 'Shaw-Carter'])).toBeNull();
    expect(
      chosenFamilyName([null, 'Shaw-Carter'], ['Carter', 'Shaw-Carter']),
    ).toBe('Shaw-Carter');
  });
});
