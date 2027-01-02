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
    const findFirst = vi.fn().mockResolvedValue(null);
    const groupFindFirst = vi.fn().mockResolvedValue(null);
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
            auditEvent: { create, findMany, findFirst },
            group: { findFirst: groupFindFirst },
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
      findFirst,
      groupFindFirst,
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
    // Page visits are left out of the full log unless asked for.
    expect(findMany).toHaveBeenCalledWith({
      where: { action: { notIn: ['page_view'] } },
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
      id: 'a1',
      action: 'group_delete',
      userId: 'u1',
      createdAt: new Date(),
      targetId: 'group-id',
      targetLabel: 'Private group',
      privateGroup: true,
    };
    findMany.mockResolvedValue([event]);
    const auditReader = {
      roles: [{ name: 'admin', scopes: [{ name: 'audit:read' }] }],
    } as AuthenticatedUser;
    const groupAdmin = {
      roles: [{ name: 'admin', scopes: [{ name: 'groups:write' }] }],
    } as AuthenticatedUser;
    expect(await audit.list(10, 0, undefined, auditReader)).toMatchObject([
      { targetId: null, targetLabel: null },
    ]);
    expect(await audit.list(10, 0, undefined, groupAdmin)).toMatchObject([
      { targetId: 'group-id', targetLabel: 'Private group' },
    ]);
    expect(
      (await audit.list(10, 0, undefined, groupAdmin))[0],
    ).not.toHaveProperty('privateGroup');
  });

  it('keeps deleted private groups private in the audit log', async () => {
    const { audit, create } = await setup();
    await audit.record('group_delete', 'u1', {
      id: 'g1',
      label: 'Private group',
      privateGroup: true,
    });
    expect(create).toHaveBeenCalledWith({
      data: {
        action: 'group_delete',
        userId: 'u1',
        targetId: 'g1',
        targetLabel: 'Private group',
        privateGroup: true,
      },
    });
  });

  it("shows one person's trail, page visits included", async () => {
    const { audit, findMany } = await setup();
    const person = '11111111-1111-4111-8111-111111111111';
    await audit.list(10, 0, undefined, undefined, person);
    expect(findMany.mock.calls[0][0].where).toEqual({ userId: person });
    await audit.list(10, 0, 'page_view');
    expect(findMany.mock.calls[1][0].where).toEqual({ action: 'page_view' });
    await expect(
      audit.list(10, 0, undefined, undefined, 'not-a-uuid'),
    ).rejects.toThrow(BadRequestException);
  });

  it('notes a page visit once every ten minutes, path only, and hides private groups', async () => {
    const { audit, create, findFirst, groupFindFirst } = await setup();
    await audit.visit('u1', '/portal/departments?tab=mine#top');
    expect(create).toHaveBeenCalledWith({
      data: {
        action: 'page_view',
        userId: 'u1',
        targetLabel: '/portal/departments',
      },
    });
    create.mockClear();
    findFirst.mockResolvedValueOnce({ id: 'recent' });
    await audit.visit('u1', '/portal/departments');
    expect(create).not.toHaveBeenCalled();
    groupFindFirst.mockResolvedValueOnce({ id: 'g1' });
    await audit.visit('u1', '/portal/groups/secret');
    expect(create).toHaveBeenCalledWith({
      data: {
        action: 'page_view',
        userId: 'u1',
        targetLabel: '/portal/groups/secret',
        privateGroup: true,
      },
    });
    for (const path of ['portal', 'https://example.com/x', '/a b', 42]) {
      await expect(audit.visit('u1', path)).rejects.toThrow(
        BadRequestException,
      );
    }
  });
});
