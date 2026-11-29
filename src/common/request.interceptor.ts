import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppUtilities } from './app.utilities';
import type { Observable } from 'rxjs';

@Injectable()
export class RequestInterceptor implements NestInterceptor {
  constructor(private readonly logger: Logger) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const route: unknown = request.route?.path;
    const payload = JSON.stringify(
      AppUtilities.redactSecrets({
        params: request.params,
        query: request.query,
        body: request.body,
      }),
    );
    this.logger.log(
      `${request.method} ${typeof route === 'string' ? route : '[unknown route]'} ${payload.length > 2000 ? `${payload.slice(0, 2000)}...[truncated]` : payload}`,
      RequestInterceptor.name,
    );
    return next.handle();
  }
}
