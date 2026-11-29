import { applyDecorators, SetMetadata } from '@nestjs/common';
import { Scopes } from './scopes.decorator';

export const ADMIN_ONLY_KEY = 'adminOnly';

/**
 * Requires the admin role and at least one of the given scopes.
 * Use this for every admin endpoint so the role check can't be forgotten.
 */
export const AdminScopes = (scope: string, ...scopes: string[]) =>
  applyDecorators(SetMetadata(ADMIN_ONLY_KEY, true), Scopes(scope, ...scopes));
