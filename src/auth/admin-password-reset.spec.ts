import { ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthFlowService } from './auth-flow.service';
import { AUTH_PURPOSE } from './auth.constants';

describe('admin password reset', () => {
  const findFirst = vi.fn();
  const createChallenge = vi.fn();
  const discardChallenge = vi.fn();
  const queueCode = vi.fn();
  let flows: AuthFlowService;
  const member = {
    id: 'user-1',
    isActive: true,
    isSuspended: false,
    emailVerified: true,
    passwordHash: 'hash',
    googleSubject: null,
    tokenVersion: 3,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    createChallenge.mockResolvedValue('created');
    queueCode.mockResolvedValue(undefined);
    flows = new AuthFlowService(
      { user: { findFirst } } as never,
      { queueCode } as never,
      { get: vi.fn() } as never,
      { createChallenge, discardChallenge } as never,
      { record: vi.fn() } as never,
    );
  });

  it('sends the member the same code as "Forgot password"', async () => {
    findFirst.mockResolvedValue(member);
    await flows.sendPasswordResetFor('member-1');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { member: { id: 'member-1' } } }),
    );
    expect(createChallenge).toHaveBeenCalledWith(
      'user-1',
      AUTH_PURPOSE.PASSWORD_RESET,
      expect.any(String),
      3,
    );
    expect(queueCode).toHaveBeenCalledWith(createChallenge.mock.calls[0][2]);
  });

  it.each([
    [null, NotFoundException],
    [{ ...member, isActive: false }, NotFoundException],
    [{ ...member, isSuspended: true }, ConflictException],
    [{ ...member, emailVerified: false }, ConflictException],
    [
      { ...member, passwordHash: null, googleSubject: 'g-1' },
      ConflictException,
    ],
  ])('says why nothing was sent (%#)', async (user, error) => {
    findFirst.mockResolvedValue(user);
    await expect(flows.sendPasswordResetFor('member-1')).rejects.toBeInstanceOf(
      error,
    );
    expect(createChallenge).not.toHaveBeenCalled();
  });

  it.each(['cooldown', 'hourly-limit'])(
    'tells the admin when the limit holds it back (%s)',
    async (result) => {
      findFirst.mockResolvedValue(member);
      createChallenge.mockResolvedValue(result);
      await expect(
        flows.sendPasswordResetFor('member-1'),
      ).rejects.toBeInstanceOf(ConflictException);
    },
  );
});
