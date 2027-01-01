import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client';
import { CONFLICT_ATTEMPTS, retryOnConflict } from './retry-on-conflict';

const conflict = () =>
  new Prisma.PrismaClientKnownRequestError('write conflict', {
    code: 'P2034',
    clientVersion: 'test',
  });

describe('retryOnConflict', () => {
  it('runs the transaction again after a write conflict', async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(conflict())
      .mockResolvedValueOnce('done');
    await expect(retryOnConflict(run)).resolves.toBe('done');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it(`gives up after ${CONFLICT_ATTEMPTS} attempts`, async () => {
    const run = vi.fn().mockRejectedValue(conflict());
    await expect(retryOnConflict(run)).rejects.toMatchObject({ code: 'P2034' });
    expect(run).toHaveBeenCalledTimes(CONFLICT_ATTEMPTS);
  });

  it('passes other errors straight on', async () => {
    const run = vi.fn().mockRejectedValue(new Error('not a conflict'));
    await expect(retryOnConflict(run)).rejects.toThrow('not a conflict');
    expect(run).toHaveBeenCalledTimes(1);
  });
});
