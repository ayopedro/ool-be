import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import { PrismaClient } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { GroupsService } from './groups.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('private groups with PostgreSQL', () => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl! }),
  });
  const groups = new GroupsService(prisma as PrismaService);
  const notifications = new NotificationsService(prisma as PrismaService);
  const suffix = randomUUID();
  let leader: AuthenticatedUser;
  let worker: AuthenticatedUser;
  let memberId: string;
  let groupId: string;

  beforeAll(async () => {
    const makeUser = async (label: string, role: string) => {
      const user = await prisma.user.create({
        data: {
          email: `${label}-${suffix}@example.test`,
          member: { create: { firstName: label, lastName: 'Test' } },
        },
        include: { member: true },
      });
      return {
        user,
        identity: {
          ...user,
          roles: [{ name: role, scopes: [] }],
        } as AuthenticatedUser,
      };
    };
    const owner = await makeUser('leader', 'member');
    const outsider = await makeUser('worker', 'worker');
    leader = owner.identity;
    worker = outsider.identity;
    memberId = outsider.user.member!.id;
    const group = await prisma.group.create({
      data: {
        name: `Private test ${suffix}`,
        tagline: 'Test',
        description: 'Test',
        leader: 'Leader',
        activities: 'Test',
        access: 'closed',
        leaderMemberId: owner.user.member!.id,
        members: { create: { memberId: owner.user.member!.id } },
        requests: { create: { memberId } },
      },
    });
    groupId = group.id;
    await prisma.recognition.create({
      data: {
        content: 'Thanks',
        authorName: 'Test',
        recipientType: 'GROUP',
        recipientId: groupId,
        recipientName: group.name,
        recipients: {
          create: {
            type: 'GROUP',
            recipientId: groupId,
            name: group.name,
            position: 0,
          },
        },
      },
    });
    await prisma.notification.create({
      data: {
        userId: worker.id,
        type: 'MEMBERSHIP',
        title: 'Request',
        body: group.name,
        targetKind: 'GROUP',
        targetId: groupId,
        groupId,
      },
    });
  });

  afterAll(async () => {
    if (groupId) {
      await prisma.recognition.deleteMany({ where: { recipientId: groupId } });
      await prisma.group.deleteMany({ where: { id: groupId } });
    }
    if (leader?.id || worker?.id)
      await prisma.user.deleteMany({
        where: {
          id: {
            in: [leader?.id, worker?.id].filter((id): id is string =>
              Boolean(id),
            ),
          },
        },
      });
    await prisma.$disconnect();
  });

  it('hides a converted group and its notifications until the leader adds the member', async () => {
    await groups.update(groupId, { isPrivate: true, access: 'open' });
    expect(await prisma.groupJoinRequest.count({ where: { groupId } })).toBe(0);
    expect(
      await prisma.recognition.findFirst({ where: { recipientId: groupId } }),
    ).toMatchObject({ hiddenForPrivateGroup: true });
    expect((await groups.list()).some((group) => group.id === groupId)).toBe(
      false,
    );
    await expect(groups.get(groupId, worker)).rejects.toMatchObject({
      status: 404,
    });
    await expect(groups.join(groupId, worker)).rejects.toMatchObject({
      status: 404,
    });
    expect((await notifications.list(worker.id, {})).items).toHaveLength(0);
    await groups.requireManager(groupId, leader);
    await groups.addMember(groupId, memberId);
    expect(await groups.get(groupId, worker)).toMatchObject({
      isPrivate: true,
      access: 'closed',
    });
    expect((await notifications.list(worker.id, {})).items).toHaveLength(1);
    await groups.update(groupId, { isPrivate: false });
    expect(
      await prisma.recognition.findFirst({ where: { recipientId: groupId } }),
    ).toMatchObject({ hiddenForPrivateGroup: false });
  });
});
