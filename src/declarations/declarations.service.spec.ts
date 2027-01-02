import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { DeclarationsService } from './declarations.service';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

function setup(
  existing = [{ id: A }, { id: B }],
  maxPosition: number | null = 1,
) {
  const prisma = {
    declaration: {
      findMany: vi.fn().mockResolvedValue(existing),
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(existing.find((item) => item.id === where.id) ?? null),
      ),
      aggregate: vi.fn().mockResolvedValue({ _max: { position: maxPosition } }),
      create: vi.fn((args: unknown) => Promise.resolve(args)),
      update: vi.fn((args: unknown) => args),
      delete: vi.fn().mockResolvedValue({}),
    },
    $transaction: vi.fn((items: unknown[]) => Promise.resolve(items)),
  };
  return {
    prisma,
    service: new DeclarationsService(prisma as unknown as PrismaService),
  };
}

describe('DeclarationsService', () => {
  it('adds a new declaration at the end', async () => {
    const { service, prisma } = setup();
    await service.create({ title: 'I am redeemed', body: 'By the blood.' });
    expect(prisma.declaration.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { title: 'I am redeemed', body: 'By the blood.', position: 2 },
      }),
    );
  });

  it('starts at the top when there are none', async () => {
    const { service, prisma } = setup([], null);
    await service.create({ title: 'First', body: 'Text' });
    expect(prisma.declaration.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ position: 0 }),
      }),
    );
  });

  it('puts them in the order given', async () => {
    const { service, prisma } = setup();
    await service.reorder({ ids: [B, A] });
    expect(prisma.declaration.update).toHaveBeenNthCalledWith(1, {
      where: { id: B },
      data: { position: 0 },
    });
    expect(prisma.declaration.update).toHaveBeenNthCalledWith(2, {
      where: { id: A },
      data: { position: 1 },
    });
  });

  it('refuses an order that leaves one out or names an unknown one', async () => {
    const { service } = setup();
    await expect(service.reorder({ ids: [A] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.reorder({ ids: [A, '00000000-0000-4000-8000-00000000000c'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('says when a declaration is not there', async () => {
    const { service } = setup();
    const missing = '00000000-0000-4000-8000-00000000000d';
    await expect(
      service.update(missing, { title: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(missing)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
