import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { logReason } from './log-reason';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

/**
 * Logs every finished response: errors for 5xx, warnings for 4xx, info
 * otherwise. Failures say what went wrong and, when signed in, who it was.
 */
export function responseLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const started = process.hrtime.bigint();
  res.once('finish', () => {
    const route: unknown = req.route?.path;
    const path =
      typeof route === 'string' ? `${req.baseUrl}${route}` : req.path;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    let line = `${req.method} ${path} ${res.statusCode} ${ms.toFixed(1)}ms`;
    if (res.statusCode >= 400) {
      const reason = logReason(res);
      const userId = (req as AuthenticatedRequest).user?.id;
      if (reason) line += ` - ${reason}`;
      if (userId) line += ` user=${userId}`;
    }
    if (res.statusCode >= 500) Logger.error(line, 'HTTP');
    else if (res.statusCode >= 400) Logger.warn(line, 'HTTP');
    else Logger.log(line, 'HTTP');
  });
  next();
}
