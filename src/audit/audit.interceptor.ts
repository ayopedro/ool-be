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

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.user?.id;
    return next.handle().pipe(
      concatMap(async (result: unknown) => {
        if (userId) {
          await this.audit.record(action, userId, auditTarget(request, result));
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

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value : undefined;

/** What the request acted on: the route's id and a name from the handler or response. */
function auditTarget(request: AuthenticatedRequest, result: unknown) {
  const body =
    result && typeof result === 'object'
      ? (result as Record<string, unknown>)
      : {};
  return {
    id:
      text(request.params?.id) ??
      text(request.params?.sourceId) ??
      text(Object.values(request.params ?? {})[0]) ??
      text(body.id),
    label: request.auditTarget ?? text(body.name) ?? text(body.title),
    privateGroup: request.auditPrivateGroup,
  };
}
