import { SetMetadata } from '@nestjs/common';
import type { AuthTokenType } from '../../auth/auth.constants';

export const AUTH_STRATEGY_KEY = 'authStrategy';

export type AuthStrategyType = AuthTokenType;

export const AuthStrategy = (strategy: AuthStrategyType) =>
  SetMetadata(AUTH_STRATEGY_KEY, strategy);
