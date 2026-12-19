import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { MemberService } from './member.service';
import { sealBirthDate } from '../personal-data/birth-date';

const finished = new Date('2026-12-18T10:00:00Z');

function setup(member: Record<string, unknown>) {
  const update = vi.fn().mockResolvedValue({ onboardedAt: finished });
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'm1',
        onboardedAt: null,
        gender: 'FEMALE',
        ...sealBirthDate(new Date('1990-04-02T00:00:00Z')),
        ...member,
      }),
      update,
    },
  } as unknown as PrismaService;
  return { service: new MemberService(prisma), update };
}

describe('finishing the welcome step', () => {
  it('finishes once gender and date of birth are on the profile', async () => {
    const { service, update } = setup({});
    await expect(service.finishOnboarding('u1')).resolves.toEqual({
      onboardedAt: finished,
    });
    expect(update).toHaveBeenCalled();
  });

  it('needs a gender', async () => {
    const { service, update } = setup({ gender: 'UNSPECIFIED' });
    await expect(service.finishOnboarding('u1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('needs a date of birth', async () => {
    const { service } = setup(sealBirthDate(null));
    await expect(service.finishOnboarding('u1')).rejects.toThrow(
      /gender and date of birth/,
    );
  });

  it('leaves members who already finished alone', async () => {
    const { service, update } = setup({
      onboardedAt: finished,
      gender: 'UNSPECIFIED',
      ...sealBirthDate(null),
    });
    await expect(service.finishOnboarding('u1')).resolves.toEqual({
      onboardedAt: finished,
    });
    expect(update).not.toHaveBeenCalled();
  });
});
