import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type { PrismaService } from '../database/prisma.service';
import { GroupsService } from '../groups/groups.service';
import { PrismaClient } from '../generated/prisma/client';
import { RecognitionFeedbackService } from './recognition-feedback.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('recognitions with PostgreSQL', () => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl! }),
  });
  const service = new RecognitionFeedbackService(prisma as PrismaService);
  const groups = new GroupsService(prisma as PrismaService);
  const suffix = randomUUID();
  const userIds: string[] = [];
  const groupIds: string[] = [];
  let giver: AuthenticatedUser;
  let ade: AuthenticatedUser;
  let bola: AuthenticatedUser;
  let chi: AuthenticatedUser;
  let admin: AuthenticatedUser;
  let choir: string;
  let ushers: string;

  const person = (user: AuthenticatedUser) => ({
    type: 'MEMBER' as const,
    id: user.member!.id!,
  });
  const told = async (recognitionId: string) =>
    (
      await prisma.notification.findMany({
        where: { targetKind: 'RECOGNITION', targetId: recognitionId },
        select: { userId: true },
      })
    )
      .map(({ userId }) => userId)
      .sort();

  beforeAll(async () => {
    const makeUser = async (firstName: string, admin = false) => {
      const user = await prisma.user.create({
        data: {
          email: `${firstName}-${suffix}@example.test`,
          emailVerified: true,
          member: { create: { firstName, lastName: 'Test' } },
        },
        include: { member: true },
      });
      userIds.push(user.id);
      return {
        ...user,
        roles: [{ name: admin ? 'admin' : 'member', scopes: [] }],
        permissionProfiles: admin
          ? [{ scopes: [{ name: 'feed:moderate' }] }]
          : [],
      } as unknown as AuthenticatedUser;
    };
    giver = await makeUser('Giver');
    ade = await makeUser('Ade');
    bola = await makeUser('Bola');
    chi = await makeUser('Chi');
    admin = await makeUser('Admin', true);
    const makeGroup = async (name: string, memberIds: string[]) => {
      const group = await prisma.group.create({
        data: {
          name: `${name} ${suffix}`,
          tagline: 'Test',
          description: 'Test',
          leader: 'Leader',
          activities: 'Test',
          access: 'open',
          members: {
            create: memberIds.map((memberId) => ({ memberId })),
          },
        },
      });
      groupIds.push(group.id);
      return group.id;
    };
    choir = await makeGroup('Choir', [chi.member!.id!]);
    ushers = await makeGroup('Ushers', []);
  });

  afterAll(async () => {
    await prisma.recognition.deleteMany({
      where: { recipients: { some: { recipientId: { in: groupIds } } } },
    });
    await prisma.recognition.deleteMany({
      where: { content: { startsWith: suffix } },
    });
    await prisma.group.deleteMany({ where: { id: { in: groupIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it('names several people and a group at once, and tells each of them', async () => {
    const item = await service.submitRecognition(
      {
        content: `${suffix} thank you`,
        anonymous: false,
        recipients: [person(ade), person(bola), { type: 'GROUP', id: choir }],
      },
      giver,
    );
    expect(item.recipient.name).toBe(`Ade Test, Bola Test and Choir ${suffix}`);
    expect(item.recipients.map(({ type, name }) => [type, name])).toEqual([
      ['MEMBER', 'Ade Test'],
      ['MEMBER', 'Bola Test'],
      ['GROUP', `Choir ${suffix}`],
    ]);
    expect(item.canAddRecipients).toBe(true);
    expect(item).not.toHaveProperty('authorUserId');
    // Chi hears through the choir; the giver isn't told about their own recognition.
    expect(await told(item.id)).toEqual([ade.id, bola.id, chi.id].sort());
    expect((await service.getRecognition(item.id)).canAddRecipients).toBe(
      false,
    );
    expect((await service.getRecognition(item.id, ade)).canAddRecipients).toBe(
      false,
    );
  });

  it('lists what you gave and what you received, through your groups too', async () => {
    const toAde = await service.submitRecognition(
      {
        content: `${suffix} to Ade`,
        anonymous: true,
        recipients: [person(ade)],
      },
      giver,
    );
    const toChoir = await service.submitRecognition(
      {
        content: `${suffix} to the choir`,
        anonymous: false,
        recipients: [{ type: 'GROUP', id: choir }],
      },
      giver,
    );
    const byAde = await service.submitRecognition(
      {
        content: `${suffix} from Ade`,
        anonymous: false,
        recipients: [person(bola)],
      },
      ade,
    );
    const ids = async (view: 'given' | 'received', user: AuthenticatedUser) =>
      (
        await service.listRecognitions({ offset: 0, limit: 100, view }, user)
      ).items
        .map(({ id }) => id)
        .filter((id) => [toAde.id, toChoir.id, byAde.id].includes(id));

    expect(await ids('given', giver)).toEqual([toChoir.id, toAde.id]);
    expect(await ids('given', ade)).toEqual([byAde.id]);
    expect(await ids('received', ade)).toEqual([toAde.id]);
    // Chi sings in the choir.
    expect(await ids('received', chi)).toEqual([toChoir.id]);
    expect(await ids('received', bola)).toEqual([byAde.id]);
    expect(await ids('received', giver)).toEqual([]);
    await expect(
      service.listRecognitions({ offset: 0, limit: 25, view: 'given' }),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('lets only the giver edit the message and add people in one go', async () => {
    const item = await service.submitRecognition(
      {
        content: `${suffix} first draft`,
        anonymous: false,
        recipients: [person(ade)],
      },
      giver,
    );
    expect(item.canEdit).toBe(true);
    expect((await service.getRecognition(item.id, admin)).canEdit).toBe(false);
    for (const someone of [ade, admin])
      await expect(
        service.updateRecognition(item.id, { content: 'Changed' }, someone),
      ).rejects.toMatchObject({ status: 403 });

    const edited = await service.updateRecognition(
      item.id,
      { content: `${suffix} better words` },
      giver,
    );
    expect(edited.content).toBe(`${suffix} better words`);
    expect(await told(item.id)).toEqual([ade.id]);

    const both = await service.updateRecognition(
      item.id,
      {
        content: `${suffix} final words`,
        recipients: [person(ade), person(bola)],
      },
      giver,
    );
    expect(both.content).toBe(`${suffix} final words`);
    expect(both.recipient.name).toBe('Ade Test and Bola Test');
    expect(await told(item.id)).toEqual([ade.id, bola.id].sort());
  });

  it('lets the giver add more, telling only the newly named', async () => {
    const item = await service.submitRecognition(
      {
        content: `${suffix} well done`,
        anonymous: true,
        recipients: [{ type: 'GROUP', id: choir }],
      },
      giver,
    );
    await expect(
      service.addRecipients(item.id, { recipients: [person(bola)] }, ade),
    ).rejects.toMatchObject({ status: 403 });

    const updated = await service.addRecipients(
      item.id,
      {
        recipients: [
          { type: 'GROUP', id: choir },
          person(chi),
          person(ade),
          { type: 'GROUP', id: ushers },
        ],
      },
      giver,
    );
    expect(updated.recipient.name).toBe(
      `Choir ${suffix}, Chi Test, Ade Test and Ushers ${suffix}`,
    );
    expect(updated.authorName).toBeNull();
    // Chi was already told through the choir, so only Ade is new.
    expect(await told(item.id)).toEqual([ade.id, chi.id].sort());
    await expect(
      service.addRecipients(item.id, { recipients: [person(giver)] }, giver),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('lets nobody add to older recognitions with no recorded giver, moderators included', async () => {
    const item = await service.submitRecognition(
      {
        content: `${suffix} from a visitor`,
        anonymous: false,
        authorName: 'Visitor',
        recipientType: 'MEMBER',
        recipientId: ade.member!.id,
      },
      undefined,
    );
    expect(item.recipients).toHaveLength(1);
    await expect(
      service.addRecipients(item.id, { recipients: [person(bola)] }, giver),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.addRecipients(item.id, { recipients: [person(bola)] }, admin),
    ).rejects.toMatchObject({ status: 403 });
    const seen = await service.getRecognition(item.id, admin);
    expect(seen.canAddRecipients).toBe(false);
    expect(seen.canDelete).toBe(true);
  });

  it('lets the giver and feed moderators delete it, with its notifications', async () => {
    const mine = await service.submitRecognition(
      {
        content: `${suffix} to delete`,
        anonymous: true,
        recipients: [person(ade)],
      },
      giver,
    );
    expect(mine.canDelete).toBe(true);
    expect((await service.getRecognition(mine.id, ade)).canDelete).toBe(false);
    await expect(service.deleteRecognition(mine.id, ade)).rejects.toMatchObject(
      { status: 403 },
    );
    await service.deleteRecognition(mine.id, giver);
    await expect(service.getRecognition(mine.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(await told(mine.id)).toEqual([]);

    const visitors = await service.submitRecognition(
      {
        content: `${suffix} visitor to delete`,
        anonymous: false,
        authorName: 'Visitor',
        recipients: [person(bola)],
      },
      undefined,
    );
    expect((await service.getRecognition(visitors.id, admin)).canDelete).toBe(
      true,
    );
    await service.deleteRecognition(visitors.id, admin);
    await expect(
      service.deleteRecognition(visitors.id, admin),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('refuses naming the same one twice, or yourself', async () => {
    await expect(
      service.submitRecognition(
        {
          content: `${suffix} twice`,
          anonymous: true,
          recipients: [person(ade), person(ade)],
        },
        giver,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.submitRecognition(
        {
          content: `${suffix} me`,
          anonymous: true,
          recipients: [person(ade), person(giver)],
        },
        giver,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('keeps a recognition hidden while any group it names is private', async () => {
    const item = await service.submitRecognition(
      {
        content: `${suffix} two groups`,
        anonymous: true,
        recipients: [
          { type: 'GROUP', id: choir },
          { type: 'GROUP', id: ushers },
        ],
      },
      giver,
    );
    const hidden = async () =>
      (
        await prisma.recognition.findUniqueOrThrow({
          where: { id: item.id },
        })
      ).hiddenForPrivateGroup;
    await groups.update(choir, { isPrivate: true });
    await groups.update(ushers, { isPrivate: true });
    expect(await hidden()).toBe(true);
    await groups.update(choir, { isPrivate: false });
    expect(await hidden()).toBe(true);
    await groups.update(ushers, { isPrivate: false });
    expect(await hidden()).toBe(false);
  });
});
