import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../test/.generated/prisma/client';
import { CrudService } from './crud.service';

class UserService extends CrudService<PrismaClient['user']> {
  constructor(model: PrismaClient['user']) {
    super(model);
  }
}

function setup() {
  const model = {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  };
  const service = new UserService(model as unknown as PrismaClient['user']);
  return { model, service };
}

describe('CrudService', () => {
  it('forwards model operations and propagates errors', async () => {
    const { model, service } = setup();
    model.findUnique.mockResolvedValue({ name: 'Ada' });
    const args = { where: { id: 1 }, select: { name: true } } as const;
    await expect(service.findUnique(args)).resolves.toEqual({ name: 'Ada' });
    expect(model.findUnique).toHaveBeenCalledWith(args);

    const error = new Error('database unavailable');
    model.create.mockRejectedValue(error);
    await expect(service.create({ data: { name: 'Ada' } })).rejects.toBe(error);
  });

  it('paginates filtered results and counts the same filter', async () => {
    const { model, service } = setup();
    const where = { name: 'Ada' };
    model.findMany.mockResolvedValue([{ id: 3 }]);
    model.count.mockResolvedValue(5);

    await expect(
      service.paginate(
        { where, select: { id: true }, orderBy: { id: 'asc' } },
        { type: 'page', page: 2, pageSize: 2 },
      ),
    ).resolves.toEqual({
      data: [{ id: 3 }],
      total: 5,
      page: 2,
      pageSize: 2,
      totalPages: 3,
    });
    expect(model.findMany).toHaveBeenCalledWith({
      where,
      select: { id: true },
      orderBy: { id: 'asc' },
      skip: 2,
      take: 2,
    });
    expect(model.count).toHaveBeenCalledWith({ where });
  });

  it('uses defaults and reports an empty page', async () => {
    const { model, service } = setup();
    model.findMany.mockResolvedValue([]);
    model.count.mockResolvedValue(0);

    await expect(service.paginate({}, { type: 'page' })).resolves.toEqual({
      data: [],
      total: 0,
      page: 1,
      pageSize: 25,
      totalPages: 0,
    });
    expect(model.count).toHaveBeenCalledWith({});
  });

  it('returns a next cursor only when another page exists', async () => {
    const { model, service } = setup();
    model.findMany
      .mockResolvedValueOnce([{ id: 1 }, { id: 2 }, { id: 3 }])
      .mockResolvedValueOnce([{ id: 3 }]);
    const args = { select: { id: true }, orderBy: { id: 'asc' } } as const;
    const getCursor = (item: { id: number }) => ({ id: item.id });

    await expect(
      service.paginate(args, { type: 'cursor', pageSize: 2, getCursor }),
    ).resolves.toEqual({
      data: [{ id: 1 }, { id: 2 }],
      hasNextPage: true,
      nextCursor: { id: 2 },
    });
    await expect(
      service.paginate(args, {
        type: 'cursor',
        pageSize: 2,
        cursor: { id: 2 },
        getCursor,
      }),
    ).resolves.toEqual({
      data: [{ id: 3 }],
      hasNextPage: false,
      nextCursor: null,
    });
    expect(model.findMany).toHaveBeenLastCalledWith({
      ...args,
      cursor: { id: 2 },
      skip: 1,
      take: 3,
    });
    expect(model.count).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination values before querying', async () => {
    const { model, service } = setup();
    for (const options of [
      { type: 'page', page: 0 },
      { type: 'page', page: 1.5 },
      { type: 'page', pageSize: 0 },
      { type: 'page', page: Number.MAX_SAFE_INTEGER, pageSize: 2 },
    ] as const) {
      await expect(service.paginate({}, options)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    await expect(
      // @ts-expect-error Runtime callers may still pass unsupported controls.
      service.paginate({ skip: 1 }, { type: 'page' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(model.findMany).not.toHaveBeenCalled();
    expect(model.count).not.toHaveBeenCalled();
  });
});
