import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../database/prisma.service';
import { PrismaClient } from '../generated/prisma/client';
import { TestimoniesService } from './testimonies.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('testimonies with PostgreSQL', () => {
  const suffix = randomUUID();
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl! }),
  });
  const service = new TestimoniesService(
    prisma as PrismaService,
    {
      reacted: async () => undefined,
    } as unknown as NotificationsService,
  );
  let userId: string;
  let roleId: string;

  beforeAll(async () => {
    const role = await prisma.role.create({
      data: { name: `testimony-${suffix}` },
    });
    roleId = role.id;
    const user = await prisma.user.create({
      data: {
        email: `testimony-${suffix}@example.test`,
        roles: { connect: { id: roleId } },
        member: { create: { firstName: 'Private', lastName: 'Member' } },
      },
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (userId) await prisma.user.delete({ where: { id: userId } });
    if (roleId) await prisma.role.delete({ where: { id: roleId } });
    await prisma.$disconnect();
  });

  it('keeps pending and rejected stories private, and publishes only one atomic review decision', async () => {
    const anonymous = await service.submit(userId, {
      content: 'Anonymous story',
      anonymous: true,
    });
    const named = await service.submit(userId, {
      content: 'Named story',
      anonymous: false,
    });
    const rejected = await service.submit(userId, {
      content: 'Rejected story',
      anonymous: false,
    });
    const ids = [anonymous.id, named.id, rejected.id];
    expect(
      (await service.publicList()).filter((item) => ids.includes(item.id)),
    ).toEqual([]);
    expect(
      (await service.pending()).filter((item) => ids.includes(item.id)),
    ).toHaveLength(3);

    await service.review(anonymous.id, 'APPROVED');
    await service.review(rejected.id, 'REJECTED');
    const decisions = await Promise.allSettled([
      service.review(named.id, 'APPROVED'),
      service.review(named.id, 'APPROVED'),
    ]);
    expect(
      decisions.filter((decision) => decision.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      decisions.filter((decision) => decision.status === 'rejected'),
    ).toHaveLength(1);
    const published = (await service.publicList()).filter((item) =>
      ids.includes(item.id),
    );
    expect(published).toHaveLength(2);
    expect(published.find((item) => item.id === anonymous.id)).toEqual({
      id: anonymous.id,
      content: 'Anonymous story',
      authorName: null,
      createdAt: anonymous.createdAt,
    });
    expect(published.find((item) => item.id === named.id)?.authorName).toBe(
      'Private Member',
    );
    expect(
      (await service.pending()).filter((item) => ids.includes(item.id)),
    ).toEqual([]);
    await expect(service.review(rejected.id, 'APPROVED')).rejects.toMatchObject(
      { status: 409 },
    );
    await expect(
      service.review(randomUUID(), 'APPROVED'),
    ).rejects.toMatchObject({ status: 404 });
  });
});
