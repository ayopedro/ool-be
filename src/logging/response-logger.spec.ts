import { Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { responseLogger } from './response-logger';

function finish(
  statusCode: number,
  route?: string,
  extra: { reason?: string; userId?: string } = {},
) {
  const req = {
    method: 'GET',
    baseUrl: '',
    path: '/members/123',
    route: route ? { path: route } : undefined,
    user: extra.userId ? { id: extra.userId } : undefined,
  } as unknown as Request;
  const res = Object.assign(new EventEmitter(), {
    statusCode,
    locals: extra.reason ? { logReason: extra.reason } : {},
  });
  const next = vi.fn();
  responseLogger(req, res as unknown as Response, next);
  expect(next).toHaveBeenCalledOnce();
  res.emit('finish');
}

describe('responseLogger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs the level that matches the status', () => {
    const log = vi.spyOn(Logger, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
    finish(200, '/members/:id');
    finish(404);
    finish(503, '/members/:id');
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^GET \/members\/:id 200 \d+\.\dms$/),
      'HTTP',
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^GET \/members\/123 404 /),
      'HTTP',
    );
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(/^GET \/members\/:id 503 /),
      'HTTP',
    );
  });

  it('says why a request failed, and who made it', () => {
    const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger, 'log').mockImplementation(() => undefined);
    finish(401, '/settings/church', {
      reason: 'Unauthorized (access token expired)',
    });
    finish(403, '/members/:id', { reason: 'Forbidden', userId: 'u1' });
    finish(200, '/members/:id', { reason: 'ignored', userId: 'u1' });
    expect(warn).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(
        /^GET \/settings\/church 401 \d+\.\dms - Unauthorized \(access token expired\)$/,
      ),
      'HTTP',
    );
    expect(warn).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/ 403 \d+\.\dms - Forbidden user=u1$/),
      'HTTP',
    );
    expect(Logger.log).toHaveBeenCalledWith(
      expect.stringMatching(/ 200 \d+\.\dms$/),
      'HTTP',
    );
  });
});
