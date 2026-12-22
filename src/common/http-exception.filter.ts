import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { logReason, noteLogReason } from '../logging/log-reason';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let errors: Record<string, string[]> | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if ('message' in body) {
        const detail: unknown = body.message;
        if (
          typeof detail === 'string' ||
          (Array.isArray(detail) &&
            detail.every((item) => typeof item === 'string'))
        ) {
          message = detail;
        } else {
          message = exception.message;
        }

        if (typeof body !== 'string' && 'errors' in body) {
          const details: unknown = body.errors;
          if (
            details !== null &&
            typeof details === 'object' &&
            !Array.isArray(details) &&
            Object.values(details).every(
              (messages) =>
                Array.isArray(messages) &&
                messages.every((item) => typeof item === 'string'),
            )
          ) {
            errors = details as Record<string, string[]>;
          }
        }
      } else {
        message = exception.message;
      }
      if (errors) {
        this.logger.warn(
          `${statusCode} ${JSON.stringify(message)} ${JSON.stringify(errors)}`,
          HttpExceptionFilter.name,
        );
      }
    } else {
      this.logger.error(exception);
    }

    // The request's log line says what went wrong, after any more specific reason. For a
    // crash, only the error's type and code: messages can quote the data involved.
    const said =
      exception instanceof HttpException
        ? Array.isArray(message)
          ? message.join('; ')
          : message
        : crashName(exception);
    const reason = logReason(response);
    noteLogReason(
      response,
      reason && reason.toLowerCase() !== said.toLowerCase()
        ? `${said} (${reason})`
        : said,
    );

    response
      .status(statusCode)
      .json({ error: { statusCode, message, ...(errors && { errors }) } });
  }
}

function crashName(exception: unknown) {
  if (!(exception instanceof Error)) return 'Internal server error';
  const code: unknown = (exception as { code?: unknown }).code;
  return typeof code === 'string'
    ? `${exception.name} ${code}`
    : exception.name;
}
