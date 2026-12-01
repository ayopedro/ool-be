import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createMongoAbility, subject } from '@casl/ability';
import type { ForcedSubject, MongoAbility } from '@casl/ability';
import { IS_PUBLIC_KEY } from '../common/decorators/is-public.decorator';
import { SCOPES_KEY } from '../common/decorators/scopes.decorator';
import { ADMIN_ONLY_KEY } from '../common/decorators/admin-scopes.decorator';
import {
  effectiveScopes,
  hasScope,
  type AuthenticatedRequest,
  hasRole,
} from './authenticated-request';

type Scope = { name: string } & ForcedSubject<'Scope'>;
type ScopeAbility = MongoAbility<['access', 'Scope' | Scope]>;

@Injectable()
export class ScopesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const scopes = this.reflector.getAllAndOverride<string[]>(
      SCOPES_KEY,
      targets,
    );
    if (!scopes) return true;

    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw new UnauthorizedException();
    if (
      this.reflector.getAllAndOverride<boolean>(ADMIN_ONLY_KEY, targets) &&
      !hasRole(user, 'admin')
    )
      throw new ForbiddenException();

    const ability = createMongoAbility<ScopeAbility>([
      {
        action: 'access',
        subject: 'Scope',
        conditions: {
          name: {
            $in: [
              ...effectiveScopes(user).map((scope) => scope.name),
              ...scopes.filter((scope) => hasScope(user, scope)),
            ],
          },
        },
      },
    ]);

    if (
      !scopes.some((scope) =>
        ability.can('access', subject('Scope', { name: scope })),
      )
    ) {
      throw new ForbiddenException();
    }
    return true;
  }
}
