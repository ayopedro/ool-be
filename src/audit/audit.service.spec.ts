import { BadRequestException, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  async function setup() {
    const create = vi.fn().mockResolvedValue({});
    const findMany = vi.fn().mockResolvedValue([]);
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
          useValue: { auditEvent: { create, findMany } },
        },
        { provide: Logger, useValue: { error } },
      ],
    }).compile();
    return { audit: module.get(AuditService), create, findMany, error };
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
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 10,
      skip: 20,
    });
    for (const [limit, offset] of [
      [0, 0],
      [101, 0],
      [10, -1],
    ]) {
      await expect(audit.list(limit, offset)).rejects.toThrow(
        BadRequestException,
      );
    }
  });
});
