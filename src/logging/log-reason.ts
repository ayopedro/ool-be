import type { Response } from 'express';

/**
 * Why a request failed, kept on the response for its log line: the client may
 * only hear "Unauthorized", but the log should say whether the token was
 * missing, expired or revoked.
 */
export function noteLogReason(response: Response, reason: string) {
  if (response.locals) response.locals.logReason = reason;
}

export function logReason(response: Response): string | undefined {
  const reason: unknown = response.locals?.logReason;
  return typeof reason === 'string' ? reason : undefined;
}
