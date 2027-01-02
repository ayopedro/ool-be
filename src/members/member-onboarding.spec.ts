import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { MemberService } from './member.service';

const finished = new Date('2026-12-18T10:00:00Z');

function setup(member: Record<string, unknown>) {
  const update = vi.fn().mockResolvedValue({ onboardedAt: finished });
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'm1',
        onboardedAt: null,
        gender: 'FEMALE',
        birthMonth: 4,
        birthDay: 2,
        ageBand: 'AGE_35_44',
        ...member,
      }),
      update,
    },
  } as unknown as PrismaService;
  return { service: new MemberService(prisma), update };
}

describe('finishing the welcome step', () => {
  it('finishes once their birthday and age range are on the profile', async () => {
    const { service, update } = setup({});
    await expect(service.finishOnboarding('u1')).resolves.toEqual({
      onboardedAt: finished,
    });
    expect(update).toHaveBeenCalled();
  });

  it('finishes when they preferred not to say their gender', async () => {
    const { service, update } = setup({ gender: 'UNSPECIFIED' });
    await service.finishOnboarding('u1');
    expect(update).toHaveBeenCalled();
  });

  it.each([{ birthMonth: null, birthDay: null }, { ageBand: null }])(
    'needs a birthday and an age range: %j',
    async (missing) => {
      const { service } = setup(missing);
      await expect(service.finishOnboarding('u1')).rejects.toThrow(
        /birthday and age range/,
      );
    },
  );

  it('leaves members who already finished alone', async () => {
    const { service, update } = setup({
      onboardedAt: finished,
      gender: 'UNSPECIFIED',
      birthMonth: null,
      ageBand: null,
    });
    await expect(service.finishOnboarding('u1')).resolves.toEqual({
      onboardedAt: finished,
    });
    expect(update).not.toHaveBeenCalled();
  });
});
