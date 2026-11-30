import { GoneException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration';
import type { PrismaService } from '../database/prisma.service';
import type { MessagingService } from '../messaging/messaging.service';
import { AccountInvitesService } from './account-invites.service';

function setup(existing: unknown, invite: unknown = null) {
  const sendAuth = vi.fn().mockResolvedValue(undefined);
  const userCreate = vi.fn().mockResolvedValue({ id: 'new-user' });
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(existing),
      create: userCreate,
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    accountInvite: {
      deleteMany: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(invite),
      update: vi.fn(),
    },
    $transaction: vi.fn((ops: unknown[]) => Promise.all(ops)),
  } as unknown as PrismaService;
  const config = new ConfigService({
    newsletter: { frontendUrl: 'https://church.example' },
  }) as ConfigService<AppConfig, true>;
  const service = new AccountInvitesService(prisma, config, {
    sendAuth,
  } as unknown as MessagingService);
  return { service, sendAuth, userCreate };
}

const person = {
  email: 'Ada@Example.org',
  firstName: 'Ada',
  lastName: 'Bello',
};

describe('AccountInvitesService', () => {
  it('creates an account and emails a welcome link', async () => {
    const { service, sendAuth, userCreate } = setup(null);
    await expect(service.inviteOrLink(person)).resolves.toEqual({
      userId: 'new-user',
      status: 'invited',
    });
    expect(userCreate.mock.calls[0][0].data).toMatchObject({
      email: 'ada@example.org',
      isActive: false,
    });
    const message = sendAuth.mock.calls[0][0];
    expect(message.to).toBe('ada@example.org');
    expect(message.text).toMatch(/https:\/\/church\.example\/welcome\/[\w-]+/);
  });

  it('leaves people who already have an account alone', async () => {
    const { service, sendAuth } = setup({
      id: 'u1',
      isActive: true,
      passwordHash: 'x',
      googleSubject: null,
    });
    await expect(service.inviteOrLink(person)).resolves.toEqual({
      userId: 'u1',
      status: 'existing',
    });
    expect(sendAuth).not.toHaveBeenCalled();
  });

  it('refuses expired or used links', async () => {
    const { service } = setup(null, {
      id: 'i1',
      usedAt: null,
      expiresAt: new Date(Date.now() - 1000),
      user: {
        id: 'u1',
        email: 'a@b.c',
        isActive: false,
        passwordHash: null,
        member: null,
      },
    });
    await expect(service.describe('token')).rejects.toBeInstanceOf(
      GoneException,
    );
  });
});
