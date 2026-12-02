import { BadRequestException, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';
import type { AuthenticatedUser } from '../auth/authenticated-request';

describe('AuditService', () => {
  async function setup() {
    const create = vi.fn().mockResolvedValue({});
    const findMany = vi.fn().mockResolvedValue([]);
    const userFindMany = vi.fn().mockResolvedValue([]);
    const error = vi.fn();
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: AuditService,
          useFactory: (prisma: PrismaService, logger: Logger) =>
            new AuditService(prisma, logger),
          inject: [PrismaService, Logger],
        },
        {
          provide: PrismaService,
          useValue: {
            auditEvent: { create, findMany },
            group: { findFirst: vi.fn().mockResolvedValue(null) },
            user: { findMany: userFindMany },
          },
        },
        { provide: Logger, useValue: { error } },
      ],
    }).compile();
    return {
      audit: module.get(AuditService),
      create,
      findMany,
      userFindMany,
      error,
    };
  }

  it('stores only the selected event and user ID and logs failed writes safely', async () => {
    const { audit, create, error } = await setup();
    await audit.record('login', 'user-1');
    expect(create).toHaveBeenCalledWith({
      data: { action: 'login', userId: 'user-1' },
    });
    create.mockRejectedValueOnce(new Error('secret database detail'));
    await expect(audit.record('logout', 'user-1')).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      'Failed to write audit event: logout',
      'AuditService',
    );
  });

  it('lists in stable order and rejects invalid pagination', async () => {
    const { audit, findMany } = await setup();
    await audit.list(10, 20);
    expect(findMany).toHaveBeenCalledWith({
      where: undefined,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 10,
      skip: 20,
    });
    for (const [limit, offset] of [
      [0, 0],
      [101, 0],
      [10, -1],
    ] as const) {
      await expect(audit.list(limit, offset)).rejects.toThrow(
        BadRequestException,
      );
    }
  });

  it('filters by action and names people by first name and last initial', async () => {
    const { audit, findMany, userFindMany } = await setup();
    findMany.mockResolvedValueOnce([
      { id: 'a1', action: 'event_create', userId: 'u1', createdAt: new Date() },
      { id: 'a2', action: 'event_create', userId: 'u2', createdAt: new Date() },
      {
        id: 'a3',
        action: 'event_create',
        userId: 'gone',
        createdAt: new Date(),
      },
    ]);
    userFindMany.mockResolvedValueOnce([
      {
        id: 'u1',
        email: 'ada@example.com',
        member: { firstName: 'Ada', lastName: 'bello' },
      },
      { id: 'u2', email: 'admin@example.com', member: null },
    ]);
    const events = await audit.list(50, 0, 'event_create');
    expect(findMany.mock.calls[0][0].where).toEqual({ action: 'event_create' });
    expect(events.map((event) => event.actor)).toEqual([
      'Ada B.',
      'a•••@example.com',
      'Removed account',
    ]);
    await expect(audit.list(50, 0, 'DROP TABLE')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('redacts private group targets except for group administrators', async () => {
    const { audit, findMany } = await setup();
    const event = {
      id: 'a1', action: 'group_delete', userId: 'u1', createdAt: new Date(),
      targetId: 'group-id', targetLabel: 'Private group', privateGroup: true,
    };
    findMany.mockResolvedValue([event]);
    const auditReader = { roles: [{ name: 'admin', scopes: [{ name: 'audit:read' }] }] } as AuthenticatedUser;
    const groupAdmin = { roles: [{ name: 'admin', scopes: [{ name: 'groups:write' }] }] } as AuthenticatedUser;
    expect(await audit.list(10, 0, undefined, auditReader)).toMatchObject([
      { targetId: null, targetLabel: null },
    ]);
    expect(await audit.list(10, 0, undefined, groupAdmin)).toMatchObject([
      { targetId: 'group-id', targetLabel: 'Private group' },
    ]);
    expect((await audit.list(10, 0, undefined, groupAdmin))[0]).not.toHaveProperty('privateGroup');
  });

  it('keeps deleted private groups private in the audit log', async () => {
    const { audit, create } = await setup();
    await audit.record('group_delete', 'u1', { id: 'g1', label: 'Private group', privateGroup: true });
    expect(create).toHaveBeenCalledWith({
      data: { action: 'group_delete', userId: 'u1', targetId: 'g1', targetLabel: 'Private group', privateGroup: true },
    });
  });
});
