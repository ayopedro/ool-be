import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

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

    response
      .status(statusCode)
      .json({ error: { statusCode, message, ...(errors && { errors }) } });
  }
}
