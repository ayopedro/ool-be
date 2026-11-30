import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { AccountInvitesService } from './account-invites.service';
import { NewcomersService } from './newcomers.service';

const details = {
  firstName: 'Thomas',
  lastName: 'Didymus',
  email: 'Thomas@Example.org',
  consent: true,
};

function setup() {
  const create = vi.fn().mockResolvedValue({
    id: 'n1',
    firstName: 'Thomas',
    lastName: 'Didymus',
    email: 'thomas@example.org',
    phone: null,
  });
  const update = vi.fn().mockResolvedValue({});
  const createMany = vi.fn().mockResolvedValue({ count: 1 });
  const userFindMany = vi.fn().mockResolvedValue([{ id: 'team-1' }]);
  const prisma = {
    newcomer: { create, update },
    notification: { createMany },
    user: { findMany: userFindMany },
  } as unknown as PrismaService;
  const inviteOrLink = vi
    .fn()
    .mockResolvedValue({ userId: 'user-1', status: 'invited' });
  const service = new NewcomersService(prisma, {
    inviteOrLink,
  } as unknown as AccountInvitesService);
  return { service, create, update, createMany, inviteOrLink };
}

describe('NewcomersService', () => {
  it('stores the form, lower-cases the email and tells the follow-up team', async () => {
    const { service, create, createMany, inviteOrLink } = setup();
    await expect(service.submit(details)).resolves.toEqual({
      status: 'received',
      account: null,
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      email: 'thomas@example.org',
      source: 'website',
    });
    expect(createMany.mock.calls[0][0].data[0]).toMatchObject({
      userId: 'team-1',
      type: 'NEWCOMER',
      targetId: 'n1',
    });
    expect(inviteOrLink).not.toHaveBeenCalled();
  });

  it('creates an account and invites them when asked', async () => {
    const { service, update, inviteOrLink } = setup();
    const result = await service.submit({ ...details, createAccount: true });
    expect(inviteOrLink).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'thomas@example.org',
        firstName: 'Thomas',
      }),
    );
    expect(update.mock.calls[0][0].data).toMatchObject({ userId: 'user-1' });
    expect(result.account).toBe('invited');
  });

  it('needs consent, a way to get in touch, and an email for an account', async () => {
    const { service } = setup();
    await expect(
      service.submit({ ...details, consent: false }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.submit({ ...details, email: null }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.submit({
        ...details,
        email: null,
        phone: '07700 900123',
        createAccount: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('quietly drops bot submissions', async () => {
    const { service, create } = setup();
    await service.submit({ ...details, website: 'spam' });
    expect(create).not.toHaveBeenCalled();
  });
});
