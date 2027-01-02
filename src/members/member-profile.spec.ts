import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { MemberService } from './member.service';

const memberId = '0d9f2c3e-1111-4a5b-8c9d-000000000001';

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: memberId,
    userId: 'user-1',
    firstName: 'Grace',
    lastName: 'Evans',
    title: 'Dr',
    addressByTitle: false,
    bio: 'Choir alto and lover of a good cup of tea.',
    occupation: 'Nurse',
    occupationVisible: true,
    phone: null,
    gender: 'FEMALE',
    birthMonth: 12,
    birthDay: 8,
    ageBand: 'AGE_35_44',
    ageBandSetOn: new Date('2027-01-01T00:00:00Z'),
    weddingDate: new Date('2015-06-20T00:00:00Z'),
    celebrationsVisible: true,
    emailVisible: true,
    phoneVisible: true,
    user: {
      email: 'grace@example.com',
      isActive: true,
      createdAt: new Date('2026-09-14T10:00:00Z'),
      emailVerified: true,
      isSuspended: false,
      lastLogin: null,
    },
    groups: [{ group: { id: 'g1', slug: 'youth', name: 'Youth' } }],
    departments: [{ department: { id: 'd1', slug: 'choir', name: 'Choir' } }],
    fellowships: [],
    memberPosts: [],
    ...overrides,
  };
}

function service(found: unknown) {
  const findFirst = vi.fn().mockResolvedValue(found);
  const prisma = { member: { findFirst } } as unknown as PrismaService;
  return { members: new MemberService(prisma), findFirst };
}

describe('member profiles', () => {
  it('shows shared celebrations as day and month only, and what they belong to', async () => {
    const { members, findFirst } = service(record());
    const profile = await members.profile('viewer', memberId);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: memberId }),
      }),
    );
    expect(profile).toMatchObject({
      name: 'Grace Evans',
      isSelf: false,
      bio: 'Choir alto and lover of a good cup of tea.',
      memberSince: '2026-09-14',
      occupation: 'Nurse',
      birthday: { month: 12, day: 8 },
      weddingAnniversary: { month: 6, day: 20 },
      groups: [{ name: 'Youth' }],
      departments: [{ name: 'Choir' }],
    });
    expect(JSON.stringify(profile)).not.toContain('1990');
  });

  it('hides celebrations the member has not shared and marks your own profile', async () => {
    const { members } = service(record({ celebrationsVisible: false }));
    const profile = await members.profile('user-1', memberId);
    expect(profile).toMatchObject({
      isSelf: true,
      birthday: null,
      weddingAnniversary: null,
    });
  });

  it('returns 404 for members who are not active', async () => {
    const { members } = service(null);
    await expect(members.profile('viewer', memberId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('hides an email or phone number the member chose not to share, except from themselves', async () => {
    const hidden = record({
      emailVisible: false,
      phoneVisible: false,
      phone: '07700 900222',
    });
    const { members } = service(hidden);
    expect(await members.profile('viewer', memberId)).toMatchObject({
      email: null,
      phone: null,
    });
    const own = service(hidden).members;
    expect(await own.profile('user-1', memberId)).toMatchObject({
      email: 'grace@example.com',
      phone: '07700 900222',
    });
  });

  it('never shows a member’s age band to other members', async () => {
    const { members } = service(record({ ageBand: 'AGE_25_34' }));
    expect(await members.profile('viewer', memberId)).toMatchObject({
      ageBand: null,
    });
  });

  it('counts every member with an age range in the age statistics, moved on by the years since', async () => {
    const findMany = vi.fn().mockResolvedValue([
      { ageBand: 'AGE_25_34', ageBandSetOn: new Date('2027-01-01T00:00:00Z') },
      { ageBand: 'AGE_25_34', ageBandSetOn: new Date('2017-01-01T00:00:00Z') },
    ]);
    const prisma = {
      member: {
        count: vi.fn().mockResolvedValue(1),
        groupBy: vi.fn().mockResolvedValue([]),
        findMany,
      },
    } as unknown as PrismaService;
    const overview = await new MemberService(prisma).overview();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ageBand: { not: null } },
      }),
    );
    expect(overview.ageBands.map((band) => band.ageBand).sort()).toEqual([
      'AGE_25_34',
      'AGE_35_44',
    ]);
  });

  it('shows a title with the name only when the member chose it', async () => {
    const plain = service(record());
    expect(await plain.members.profile('viewer', memberId)).toMatchObject({
      name: 'Grace Evans',
    });
    const titled = service(record({ addressByTitle: true }));
    expect(await titled.members.profile('viewer', memberId)).toMatchObject({
      name: 'Dr Grace Evans',
    });
  });
  it('hides an occupation the member chose not to show, except from themselves', async () => {
    const hidden = record({ occupationVisible: false });
    const { members } = service(hidden);
    expect(await members.profile('viewer', memberId)).toMatchObject({
      occupation: null,
    });
    const { members: own } = service(hidden);
    expect(await own.profile('user-1', memberId)).toMatchObject({
      isSelf: true,
      occupation: 'Nurse',
    });
  });
});
