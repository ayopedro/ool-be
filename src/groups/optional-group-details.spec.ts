import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { CreateGroupDto } from './groups.dto';
import { GroupsService } from './groups.service';

vi.mock('../members/owner-memberships', () => ({
  addOwnersToCommunity: vi.fn(),
  lockOwnerMemberships: vi.fn(),
}));

const required = {
  name: 'Choir',
  tagline: 'We sing',
  description: 'Sunday worship team',
  access: 'open',
};

const invalidFields = (body: object) =>
  validateSync(plainToInstance(CreateGroupDto, body)).map(
    (error) => error.property,
  );

describe('creating a group without a leader or activities', () => {
  it('accepts a group with neither', () => {
    expect(invalidFields(required)).toEqual([]);
    expect(invalidFields({ ...required, leader: '', activities: '' })).toEqual(
      [],
    );
  });

  it('still requires the name', () => {
    expect(invalidFields({ ...required, name: '' })).toEqual(['name']);
  });

  it('stores them as empty', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'g1' });
    const tx = { group: { create } };
    const prisma = {
      $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;
    await new GroupsService(prisma).create(required as CreateGroupDto);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ leader: '', activities: '' }),
    });
  });
});
