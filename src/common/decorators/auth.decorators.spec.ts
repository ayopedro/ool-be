import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AUTH_STRATEGY_KEY, AuthStrategy } from './auth-strategy.decorator';
import { IS_PUBLIC_KEY, IsPublic } from './is-public.decorator';
import { SCOPES_KEY, Scopes } from './scopes.decorator';

@IsPublic()
@AuthStrategy('access')
@Scopes('portal:read')
class ExampleController {
  publicRoute() {}

  @IsPublic(false)
  @AuthStrategy('refresh')
  @Scopes('session:refresh', 'admin:session')
  refreshRoute() {}
}

describe('auth decorators', () => {
  const reflector = new Reflector();

  it('marks a controller public and selects its access token strategy', () => {
    const targets = [
      ExampleController.prototype.publicRoute,
      ExampleController,
    ];

    expect(reflector.getAllAndOverride(IS_PUBLIC_KEY, targets)).toBe(true);
    expect(reflector.getAllAndOverride(AUTH_STRATEGY_KEY, targets)).toBe(
      'access',
    );
    expect(reflector.getAllAndOverride(SCOPES_KEY, targets)).toEqual([
      'portal:read',
    ]);
  });

  it('allows route metadata to override controller metadata', () => {
    const targets = [
      ExampleController.prototype.refreshRoute,
      ExampleController,
    ];

    expect(reflector.getAllAndOverride(IS_PUBLIC_KEY, targets)).toBe(false);
    expect(reflector.getAllAndOverride(AUTH_STRATEGY_KEY, targets)).toBe(
      'refresh',
    );
    expect(reflector.getAllAndOverride(SCOPES_KEY, targets)).toEqual([
      'session:refresh',
      'admin:session',
    ]);
  });
});
