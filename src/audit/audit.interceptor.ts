import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { concatMap } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { AUDIT_ACTION_KEY } from './audit-action.decorator';
import { AuditService, type AuditAction } from './audit.service';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
    private readonly logger: Logger,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const action = this.reflector.get<AuditAction>(
      AUDIT_ACTION_KEY,
      context.getHandler(),
    );
    if (!action) return next.handle();

    const userId = context.switchToHttp().getRequest<AuthenticatedRequest>()
      .user?.id;
    return next.handle().pipe(
      concatMap(async (result: unknown) => {
        if (userId) {
          await this.audit.record(action, userId);
        } else {
          this.logger.error(
            `Cannot write audit event without an actor: ${action}`,
            AuditInterceptor.name,
          );
        }
        return result;
      }),
    );
  }
}
