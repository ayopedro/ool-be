import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, Observable } from 'rxjs';
import {
  API_RESPONSE_METADATA_KEY,
  type ApiResponseMetadataOptions,
} from './decorators/api-response-metadata.decorator';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const metadata = this.reflector.getAllAndOverride<
      ApiResponseMetadataOptions | undefined
    >(API_RESPONSE_METADATA_KEY, [context.getHandler(), context.getClass()]);

    return next.handle().pipe(
      map((data: unknown) => ({
        message: metadata?.message ?? 'Success',
        data: data ?? null,
      })),
    );
  }
}
