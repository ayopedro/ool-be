import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Observable } from 'rxjs';

@Injectable()
export class RequestInterceptor implements NestInterceptor {
  constructor(private readonly logger: Logger) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const route: unknown = request.route?.path;
    this.logger.log(
      `${request.method} ${typeof route === 'string' ? route : '[unknown route]'}`,
      RequestInterceptor.name,
    );
    return next.handle();
  }
}
