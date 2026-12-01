import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { configuration, type AppConfig } from '../src/config/configuration';
import { PrismaService } from '../src/database/prisma.service';
import { RecognitionFeedbackService } from '../src/recognition-feedback/recognition-feedback.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
const suffix = randomUUID();

describe.skipIf(!databaseUrl)(
  'recognition notifications with PostgreSQL',
  () => {
    let prisma: PrismaService;
    let service: RecognitionFeedbackService;
    let groupId: string;
    let roleId: string;
    let memberIds: string[];
    let userIds: string[];
    let recognitionId: string;

    beforeAll(async () => {
      vi.stubEnv('DATABASE_URL', databaseUrl);
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
      vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
      vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
      vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
      vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
      vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
      prisma = new PrismaService(
        new ConfigService<AppConfig, true>(configuration()),
      );
      service = new RecognitionFeedbackService(prisma);
      const role = await prisma.role.create({
        data: { name: `recognition-${suffix}` },
      });
      roleId = role.id;
      const users = await Promise.all(
        ['one', 'two', 'muted', 'inactive', 'pending'].map((name) =>
          prisma.user.create({
            data: {
              email: `${name}-${suffix}@example.test`,
              roles: { connect: { id: roleId } },
              emailVerified: true,
              isActive: name !== 'inactive',
              member: { create: { firstName: name, lastName: 'Member' } },
            },
            include: { member: true },
          }),
        ),
      );
      userIds = users.map((user) => user.id);
      memberIds = users.map((user) => user.member!.id);
      const group = await prisma.group.create({
        data: {
          name: `Choir ${suffix}`,
          tagline: 'Choir',
          description: 'Choir',
          leader: 'Leader',
          activities: 'Singing',
          access: 'closed',
          members: {
            create: memberIds.slice(0, 4).map((memberId) => ({ memberId })),
          },
          requests: { create: { memberId: memberIds[4] } },
        },
      });
      groupId = group.id;
      await prisma.notificationTypeMute.create({
        data: { userId: userIds[2], type: 'RECOGNITION' },
      });
    });

    afterAll(async () => {
      if (prisma) {
        if (recognitionId) {
          await prisma.notification.deleteMany({
            where: { targetId: recognitionId },
          });
          await prisma.recognition.deleteMany({ where: { id: recognitionId } });
        }
        if (groupId) await prisma.group.deleteMany({ where: { id: groupId } });
        if (userIds)
          await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        if (roleId) await prisma.role.deleteMany({ where: { id: roleId } });
        await prisma.$disconnect();
      }
      vi.unstubAllEnvs();
    });

    it('notifies all eligible members, excluding muted, inactive and pending users', async () => {
      const result = await service.submitRecognition({
        content: 'Thank you',
        anonymous: true,
        recipientType: 'GROUP',
        recipientId: groupId,
      });
      recognitionId = result.id;
      expect(result.authorName).toBeNull();
      const notifications = await prisma.notification.findMany({
        where: { targetId: result.id },
        select: { userId: true, type: true, targetKind: true },
      });
      expect(notifications).toHaveLength(2);
      expect(notifications.map((item) => item.userId).sort()).toEqual(
        userIds.slice(0, 2).sort(),
      );
      expect(
        notifications.every(
          (item) =>
            item.type === 'RECOGNITION' && item.targetKind === 'RECOGNITION',
        ),
      ).toBe(true);
    });
  },
);
