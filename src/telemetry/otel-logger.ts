import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { logs, SeverityNumber } from '@opentelemetry/api-logs';
import { inspect } from 'node:util';
import { maskEmails, maskEmailText } from '../logging/mask-emails';

const severities: Record<LogLevel, SeverityNumber> = {
  verbose: SeverityNumber.TRACE,
  debug: SeverityNumber.DEBUG,
  log: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
  fatal: SeverityNumber.FATAL,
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
        severityNumber: severities[logLevel],
        severityText: logLevel.toUpperCase(),
        attributes: {
          ...(context ? { 'log.context': context } : {}),
          ...(stack ? { 'exception.stacktrace': stack } : {}),
        },
      });
    }
  }
}
