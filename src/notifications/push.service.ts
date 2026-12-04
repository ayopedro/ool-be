import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import type { AppConfig } from '../config/configuration';
import type { Notification } from '../generated/prisma/client';
import { notificationVisibleTo } from './notifications.service';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts up to 100 messages per request. */
const CHUNK = 100;
/** Notifications older than this are not pushed: a late buzz is worse than none. */
const FRESH_FOR = '1 hour';
const BATCH = 500;

type ExpoTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  badge: number;
  channelId: 'default';
  data: Record<string, string>;
};

/**
 * Sends notifications to people's phones. Rather than every notification path calling this,
 * a short cron picks up anything new (or refreshed by an upsert) that hasn't been pushed yet,
 * so every notification type is covered, including ones added later.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async register(userId: string, token: string, platform: string) {
    // A phone has one token; if someone else signs in on it, it becomes theirs.
    await this.prisma.pushDevice.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform, lastSeenAt: new Date() },
    });
  }

  async unregister(userId: string, token: string) {
    await this.prisma.pushDevice.deleteMany({ where: { userId, token } });
  }

  @Cron('*/10 * * * * *')
  async sendPending() {
    if (this.running) return;
    this.running = true;
    try {
      await this.sendBatch();
    } catch (error) {
      this.logger.error('Failed to send push notifications', error);
    } finally {
      this.running = false;
    }
  }

  /** Claims unpushed notifications (safe across instances) and sends them. */
  async sendBatch() {
    const claimed = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "notifications" SET "pushedAt" = now()
      WHERE "id" IN (
        SELECT n."id" FROM "notifications" n
        WHERE (n."pushedAt" IS NULL OR n."pushedAt" < n."createdAt")
          AND n."readAt" IS NULL
          AND n."createdAt" > now() - ${FRESH_FOR}::interval
          AND EXISTS (SELECT 1 FROM "push_devices" d WHERE d."userId" = n."userId")
        ORDER BY n."createdAt"
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    if (!claimed.length) return 0;
    const ids = claimed.map((row) => row.id);

    const owners = await this.prisma.notification.findMany({
      where: { id: { in: ids } },
      select: { userId: true },
      distinct: ['userId'],
    });
    const messages: PushMessage[] = [];
    for (const { userId } of owners) {
      const [visible, unread, devices] = await Promise.all([
        this.prisma.notification.findMany({
          where: { AND: [notificationVisibleTo(userId), { id: { in: ids } }] },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.notification.count({
          where: { AND: [notificationVisibleTo(userId), { readAt: null }] },
        }),
        this.prisma.pushDevice.findMany({
          where: { userId },
          select: { token: true },
        }),
      ]);
      for (const notification of visible)
        for (const device of devices)
          messages.push(toMessage(device.token, notification, unread));
    }
    await this.deliver(messages);
    return messages.length;
  }

  private async deliver(messages: PushMessage[]) {
    const accessToken = this.config.get('push.expoAccessToken', {
      infer: true,
    });
    const dead = new Set<string>();
    for (let start = 0; start < messages.length; start += CHUNK) {
      const chunk = messages.slice(start, start + CHUNK);
      try {
        const response = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify(chunk),
        });
        if (!response.ok) {
          this.logger.warn(`Expo push returned ${response.status}`);
          continue;
        }
        const { data } = (await response.json()) as { data?: ExpoTicket[] };
        (data ?? []).forEach((ticket, index) => {
          if (ticket.status !== 'error') return;
          if (ticket.details?.error === 'DeviceNotRegistered')
            dead.add(chunk[index].to);
          else this.logger.warn(`Push failed: ${ticket.message ?? 'unknown'}`);
        });
      } catch (error) {
        this.logger.warn(`Expo push request failed: ${String(error)}`);
      }
    }
    if (dead.size)
      await this.prisma.pushDevice.deleteMany({
        where: { token: { in: [...dead] } },
      });
  }
}

/** What the phone shows, plus enough for the app to open the right screen when tapped. */
export function toMessage(
  token: string,
  notification: Notification,
  badge: number,
): PushMessage {
  return {
    to: token,
    title: notification.title,
    body: notification.body,
    sound: 'default',
    badge,
    channelId: 'default',
    data: {
      notificationId: notification.id,
      type: notification.type,
      targetKind: notification.targetKind,
      targetId: notification.targetId,
      ...(notification.fellowshipId
        ? { fellowshipId: notification.fellowshipId }
        : {}),
      ...(notification.groupId ? { groupId: notification.groupId } : {}),
    },
  };
}
