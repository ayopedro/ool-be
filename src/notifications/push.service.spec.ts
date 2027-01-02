import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../database/prisma.service';
import { PushService, toMessage } from './push.service';
import { EXPO_PUSH_TOKEN } from './notifications.dto';

const notification = {
  id: 'n1',
  userId: 'u1',
  type: 'FELLOWSHIP_POST',
  title: 'New post',
  body: 'Ada posted in Wednesday group',
  targetKind: 'FELLOWSHIP_POST',
  targetId: 'p1',
  fellowshipId: 'f1',
  groupId: null,
  createdAt: new Date(),
  readAt: null,
  pushedAt: null,
};

function setup(config: Record<string, unknown> = {}) {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'n1' }]),
    notification: {
      findMany: vi
        .fn()
        .mockResolvedValueOnce([{ userId: 'u1' }])
        .mockResolvedValueOnce([notification]),
      count: vi.fn().mockResolvedValue(3),
    },
    pushDevice: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { token: 'ExponentPushToken[aaa]' },
          { token: 'ExponentPushToken[bbb]' },
        ]),
      deleteMany: vi.fn(),
      upsert: vi.fn(),
    },
  };
  const service = new PushService(
    prisma as unknown as PrismaService,
    { get: (key: string) => config[key] } as unknown as ConfigService<
      never,
      true
    >,
  );
  return { prisma, service };
}

afterEach(() => vi.unstubAllGlobals());

describe('PushService', () => {
  it('sends claimed notifications to every phone with the unread badge', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ status: 'ok' }, { status: 'ok' }] }),
    });
    vi.stubGlobal('fetch', fetch);
    const { service, prisma } = setup({ 'push.expoAccessToken': 'secret' });

    expect(await service.sendBatch()).toBe(2);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    expect(init.headers.Authorization).toBe('Bearer secret');
    const sent = JSON.parse(init.body);
    expect(sent.map((m: { to: string }) => m.to)).toEqual([
      'ExponentPushToken[aaa]',
      'ExponentPushToken[bbb]',
    ]);
    expect(sent[0]).toMatchObject({
      title: 'New post',
      badge: 3,
      data: {
        targetKind: 'FELLOWSHIP_POST',
        targetId: 'p1',
        fellowshipId: 'f1',
      },
    });
    // Only notifications the person may still see are pushed.
    expect(
      prisma.notification.findMany.mock.calls[1][0].where.AND[0],
    ).toMatchObject({
      userId: 'u1',
    });
    expect(prisma.pushDevice.deleteMany).not.toHaveBeenCalled();
  });

  it('forgets phones Expo says are no longer registered', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            { status: 'ok' },
            { status: 'error', details: { error: 'DeviceNotRegistered' } },
          ],
        }),
      }),
    );
    const { service, prisma } = setup();
    await service.sendBatch();
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ['ExponentPushToken[bbb]'] } },
    });
  });

  it('does nothing when nothing is waiting', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { service, prisma } = setup();
    prisma.$queryRaw.mockResolvedValue([]);
    expect(await service.sendBatch()).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('moves a phone to whoever signs in on it', async () => {
    const { service, prisma } = setup();
    await service.register('u2', 'ExponentPushToken[aaa]', 'ios');
    expect(prisma.pushDevice.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { token: 'ExponentPushToken[aaa]' },
        update: expect.objectContaining({ userId: 'u2' }),
      }),
    );
  });

  it('leaves out the group id when there is none', () => {
    const message = toMessage('t', notification as never, 0);
    expect(message.data).not.toHaveProperty('groupId');
  });

  it('accepts only Expo push tokens', () => {
    expect(EXPO_PUSH_TOKEN.test('ExponentPushToken[abc-123_X]')).toBe(true);
    expect(EXPO_PUSH_TOKEN.test('ExpoPushToken[abc]')).toBe(true);
    expect(EXPO_PUSH_TOKEN.test('https://evil.example')).toBe(false);
  });
});
