import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  PrismaClient,
  FellowshipMeetingMode,
} from '../generated/prisma/client';
import type { PrismaService } from '../database/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { GroupsService } from '../groups/groups.service';
import { DepartmentsService } from '../departments/departments.service';
import { FellowshipsService } from '../fellowships/fellowships.service';
import { MemberService } from './member.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)(
  'owner memberships and profile dates with PostgreSQL',
  () => {
    const prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl! }),
    });
    const database = prisma as PrismaService;
    const groups = new GroupsService(database);
    const departments = new DepartmentsService(database);
    const fellowships = new FellowshipsService(
      database,
      {} as NotificationsService,
    );
    const members = new MemberService(database);
    const suffix = randomUUID();
    const groupIds: string[] = [];
    const departmentIds: string[] = [];
    const fellowshipIds: string[] = [];
    let userId = '';

    afterAll(async () => {
      await prisma.group.deleteMany({ where: { id: { in: groupIds } } });
      await prisma.department.deleteMany({
        where: { id: { in: departmentIds } },
      });
      await prisma.fellowship.deleteMany({
        where: { id: { in: fellowshipIds } },
      });
      if (userId) await prisma.user.deleteMany({ where: { id: userId } });
      await prisma.$disconnect();
    });

    it('enrols the owner before and after profile creation and protects memberships and dates', async () => {
      const user = await prisma.user.create({
        data: { email: `${suffix}@example.test`, isSuperAdmin: true },
      });
      userId = user.id;
      const makeGroup = async () => {
        const group = await groups.create({
          name: 'Test',
          tagline: 'Test',
          description: 'Test',
          leader: 'Test',
          activities: 'Test',
          access: 'information-only',
        });
        groupIds.push(group.id);
        return group.id;
      };
      const makeDepartment = async () => {
        const department = await departments.create({
          slug: randomUUID(),
          name: 'Test',
          tagline: 'Test',
          description: 'Test',
          activities: [],
        });
        departmentIds.push(department.id);
        return department.id;
      };
      const makeFellowship = async () => {
        const fellowship = await fellowships.create(
          {
            name: 'Test',
            description: 'Test',
            area: 'Test',
            meetingDayOfWeek: 1,
            meetingStartTime: '10:00',
            timezone: 'Europe/London',
            meetingMode: FellowshipMeetingMode.IN_PERSON,
          },
          userId,
        );
        fellowshipIds.push(fellowship.id);
        return fellowship.id;
      };

      await makeGroup();
      await makeDepartment();
      await makeFellowship();
      const profile = await members.updateOwn(userId, {
        firstName: 'Owner',
        lastName: 'Test',
      });
      await makeGroup();
      await makeDepartment();
      await makeFellowship();
      expect(
        await prisma.groupMember.count({
          where: { memberId: profile.id, groupId: { in: groupIds } },
        }),
      ).toBe(2);
      expect(
        await prisma.departmentMembership.count({
          where: { memberId: profile.id, departmentId: { in: departmentIds } },
        }),
      ).toBe(2);
      expect(
        await prisma.fellowshipMembership.count({
          where: { memberId: profile.id, fellowshipId: { in: fellowshipIds } },
        }),
      ).toBe(2);
      await groups.update(groupIds[0], { access: 'open' });
      await expect(
        groups.update(groupIds[0], { access: 'information-only' }),
      ).resolves.toMatchObject({ access: 'information-only' });
      await expect(groups.leave(groupIds[0], userId)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        groups.removeMember(groupIds[0], profile.id),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        departments.removeMember(departmentIds[0], profile.id),
      ).rejects.toMatchObject({ status: 403 });

      const writes = await Promise.allSettled([
        members.updateOwn(userId, { weddingDate: '2010-01-02' }),
        members.updateOwn(userId, { weddingDate: '2011-01-02' }),
      ]);
      expect(
        writes.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        writes.filter((result) => result.status === 'rejected'),
      ).toHaveLength(1);
      await members.updateDates(profile.id, { weddingDate: '2012-01-02' });
      await expect(
        members.updateOwn(userId, { weddingDate: null }),
      ).rejects.toMatchObject({ status: 409 });
      expect((await members.own(userId)).weddingDate).toBe('2012-01-02');

      // From a full date, only the birthday and age range are stored.
      await members.updateOwn(userId, { dateOfBirth: '1990-01-02' });
      await members.updateOwn(userId, { birthday: '03-04' });
      expect(await members.own(userId)).toMatchObject({
        birthday: '03-04',
        ageBand: 'AGE_35_44',
      });
      const row = await prisma.member.findUniqueOrThrow({
        where: { id: profile.id },
      });
      expect(row.encryptedDateOfBirth).toBeNull();
      expect(JSON.stringify(row)).not.toContain('1990');
    });
  },
);
