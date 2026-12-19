import { Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { responseLogger } from './response-logger';

function finish(statusCode: number, route?: string) {
  const req = {
    method: 'GET',
    baseUrl: '',
    path: '/members/123',
    route: route ? { path: route } : undefined,
  } as unknown as Request;
  const res = Object.assign(new EventEmitter(), { statusCode });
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
});
