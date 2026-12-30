import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { logs, SeverityNumber } from '@opentelemetry/api-logs';
import { inspect } from 'node:util';
import { maskEmails, maskEmailText } from '../logging/mask-emails';

/**
 * OpenTelemetry's severity for each Nest level. Grafana sets each line's detected level from the
 * text, so it uses OpenTelemetry's names: Nest's "log" and "verbose" would be unknown to it.
 */
export const severities: Record<
  LogLevel,
  { number: SeverityNumber; text: string }
> = {
  verbose: { number: SeverityNumber.TRACE, text: 'TRACE' },
  debug: { number: SeverityNumber.DEBUG, text: 'DEBUG' },
  log: { number: SeverityNumber.INFO, text: 'INFO' },
  warn: { number: SeverityNumber.WARN, text: 'WARN' },
  error: { number: SeverityNumber.ERROR, text: 'ERROR' },
  fatal: { number: SeverityNumber.FATAL, text: 'FATAL' },
};

function text(message: unknown): string {
  if (typeof message === 'string') return message;
  if (message instanceof Error) return message.message;
  return inspect(message, { depth: 4, breakLength: Infinity });
}

/** Prints like Nest's console logger and also sends each line to OpenTelemetry, with email addresses masked. */
export class OtelLogger extends ConsoleLogger {
  protected printMessages(
    rawMessages: unknown[],
    context = '',
    logLevel: LogLevel = 'log',
    writeStreamType?: 'stdout' | 'stderr',
    rawStack?: unknown,
    params?: Record<string, unknown>,
  ): void {
    const messages = rawMessages.map((message) => maskEmails(message));
    const errorStack =
      typeof rawStack === 'string' ? maskEmailText(rawStack) : rawStack;
    super.printMessages(
      messages,
      context,
      logLevel,
      writeStreamType,
      errorStack,
      params,
    );
    const logger = logs.getLogger('ool-be');
    for (const message of messages) {
      const stack =
        typeof errorStack === 'string'
          ? errorStack
          : message instanceof Error
            ? message.stack
            : undefined;
      logger.emit({
        body: text(message),
        severityNumber: severities[logLevel].number,
        severityText: severities[logLevel].text,
        attributes: {
          ...(context ? { 'log.context': context } : {}),
          ...(stack ? { 'exception.stacktrace': stack } : {}),
        },
      });
    }
  }
}
