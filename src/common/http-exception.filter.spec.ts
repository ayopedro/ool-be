import {
  ForbiddenException,
  UnauthorizedException,
  type ArgumentsHost,
  type Logger,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HttpExceptionFilter } from './http-exception.filter';

function run(exception: unknown, locals: Record<string, unknown> = {}) {
  const logger = { warn: vi.fn(), error: vi.fn() };
  const response = {
    locals,
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter(logger as unknown as Logger).catch(exception, host);
  return { response, logger };
}

describe('HttpExceptionFilter', () => {
  it('keeps what the client was told for the log line', () => {
    const { response } = run(new ForbiddenException('Leaders only'));
    expect(response.locals.logReason).toBe('Leaders only');
    expect(response.json).toHaveBeenCalledWith({
      error: { statusCode: 403, message: 'Leaders only' },
    });
  });

  it('adds the guard’s reason without telling the client', () => {
    const { response } = run(new UnauthorizedException(), {
      logReason: 'access token expired',
    });
    expect(response.locals.logReason).toBe(
      'Unauthorized (access token expired)',
    );
    expect(response.json).toHaveBeenCalledWith({
      error: { statusCode: 401, message: 'Unauthorized' },
    });
  });

  it('logs only the type and code of a crash, never its message', () => {
    const crash = Object.assign(new Error('Unique constraint on ada@x.org'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    const { response, logger } = run(crash);
    expect(response.locals.logReason).toBe(
      'PrismaClientKnownRequestError P2002',
    );
    expect(logger.error).toHaveBeenCalledWith(crash);
    expect(response.json).toHaveBeenCalledWith({
      error: { statusCode: 500, message: 'Internal server error' },
    });
  });
});
