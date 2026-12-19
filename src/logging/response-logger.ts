import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Logs every finished response: errors for 5xx, warnings for 4xx, info otherwise. */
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
    const line = `${req.method} ${path} ${res.statusCode} ${ms.toFixed(1)}ms`;
    if (res.statusCode >= 500) Logger.error(line, 'HTTP');
    else if (res.statusCode >= 400) Logger.warn(line, 'HTTP');
    else Logger.log(line, 'HTTP');
  });
  next();
}
