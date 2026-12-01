import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { DepartmentsService } from './departments.service';

function setup(found: boolean) {
  const update = vi.fn().mockResolvedValue({});
  const del = vi.fn().mockResolvedValue({ name: 'Choir' });
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue(found ? [{ archived: false }] : []),
    department: { update, delete: del },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaService;
  const service = new DepartmentsService(
    prisma,
    {} as unknown as NotificationsService,
  );
  return { service, update, del };
}

describe('department delete', () => {
  it('clears the leader link before deleting', async () => {
    const { service, update, del } = setup(true);
    await expect(service.remove('d1')).resolves.toBe('Choir');
    expect(update).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: { leaderMemberId: null },
    });
    expect(del).toHaveBeenCalledWith({
      where: { id: 'd1' },
      select: { name: true },
    });
  });

  it('404s for unknown departments', async () => {
    const { service, del } = setup(false);
    await expect(service.remove('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(del).not.toHaveBeenCalled();
  });
});
