import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import type { MemberService } from '../members/member.service';
import { notBlockedBy } from './blocks';
import { SafetyService } from './safety.service';

const reviewer = {
  id: 'u-reviewer',
  roles: [{ name: 'admin', scopes: [{ name: 'reports:manage' }] }],
} as unknown as AuthenticatedUser;
const reviewerWhoSuspends = {
  id: 'u-boss',
  roles: [
    {
      name: 'admin',
      scopes: [{ name: 'reports:manage' }, { name: 'member:suspend' }],
    },
  ],
} as unknown as AuthenticatedUser;

const openReport = {
  id: 'r1',
  status: 'OPEN',
  targetKind: 'MEMBER_POST',
  targetId: 'post-1',
  reportedMemberId: 'm-author',
  reportedMember: { firstName: 'Sam', lastName: 'Poster' },
};

function setup() {
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue({ id: 'm-reporter' }),
    },
    memberPost: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ content: 'Rude words', authorId: 'm-author' }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    contentReport: {
      create: vi.fn().mockResolvedValue({ id: 'r1' }),
      findUnique: vi.fn().mockResolvedValue(openReport),
      findMany: vi.fn().mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]),
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    notification: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    user: { findMany: vi.fn().mockResolvedValue([{ id: 'u-reviewer' }]) },
    memberBlock: {
      upsert: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: vi.fn().mockResolvedValue([]),
  };
  const members = { setSuspension: vi.fn().mockResolvedValue({}) };
  const service = new SafetyService(
    prisma as unknown as PrismaService,
    members as unknown as MemberService,
  );
  return { prisma, members, service };
}

describe('SafetyService', () => {
  it('records a report with what was said and tells the reviewers', async () => {
    const { prisma, service } = setup();
    await expect(
      service.report('u-reporter', {
        kind: 'MEMBER_POST',
        id: 'post-1',
        reason: 'HARASSMENT',
      }),
    ).resolves.toEqual({ id: 'r1', alreadyReported: false });
    expect(prisma.contentReport.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reportedMemberId: 'm-author',
          snapshot: 'Rude words',
          context: 'Community post',
        }),
      }),
    );
    expect(prisma.notification.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            userId: 'u-reviewer',
            type: 'REPORT',
            targetKind: 'REPORT',
            targetId: 'r1',
          }),
        ],
      }),
    );
  });

  it('accepts reporting the same thing twice without a second report', async () => {
    const { prisma, service } = setup();
    prisma.contentReport.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      service.report('u-reporter', {
        kind: 'MEMBER_POST',
        id: 'post-1',
        reason: 'SPAM',
      }),
    ).resolves.toEqual({ id: null, alreadyReported: true });
  });

  it('does not let people report themselves', async () => {
    const { prisma, service } = setup();
    prisma.member.findUnique.mockResolvedValue({ id: 'm-author' });
    await expect(
      service.report('u-author', {
        kind: 'MEMBER_POST',
        id: 'post-1',
        reason: 'SPAM',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('removes the content and closes every open report of it', async () => {
    const { prisma, members, service } = setup();
    const { result } = await service.resolve(reviewer, 'r1', {
      removeContent: true,
    });
    expect(result).toEqual({ id: 'r1', outcome: 'REMOVED', resolved: 2 });
    expect(prisma.memberPost.deleteMany).toHaveBeenCalledWith({
      where: { id: 'post-1' },
    });
    expect(members.setSuspension).not.toHaveBeenCalled();
    expect(prisma.contentReport.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['r1', 'r2'] } } }),
    );
  });

  it('needs the suspend permission to suspend', async () => {
    const { members, service } = setup();
    await expect(
      service.resolve(reviewer, 'r1', { suspend: true }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(members.setSuspension).not.toHaveBeenCalled();

    const { result } = await service.resolve(reviewerWhoSuspends, 'r1', {
      suspend: true,
      removeContent: true,
    });
    expect(members.setSuspension).toHaveBeenCalledWith('m-author', true);
    expect(result.outcome).toBe('REMOVED_AND_SUSPENDED');
  });

  it('refuses a report that was already dealt with', async () => {
    const { prisma, service } = setup();
    prisma.contentReport.findUnique.mockResolvedValue({
      ...openReport,
      status: 'RESOLVED',
    });
    await expect(service.resolve(reviewer, 'r1', {})).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('does not let people block themselves', async () => {
    const { prisma, service } = setup();
    prisma.member.findUnique.mockResolvedValue({
      userId: 'u-me',
      firstName: 'Me',
      lastName: 'Myself',
    });
    await expect(service.block('u-me', 'm-me')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.memberBlock.upsert).not.toHaveBeenCalled();
  });
});

describe('notBlockedBy', () => {
  it('leaves out people the viewer blocked, and nothing when signed out', () => {
    expect(notBlockedBy('u-me')).toEqual({
      blockedBy: { none: { blockerUserId: 'u-me' } },
    });
    expect(notBlockedBy(undefined)).toEqual({});
  });
});
