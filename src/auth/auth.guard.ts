import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JsonWebTokenError } from 'jsonwebtoken';
import type { AppConfig } from '../config/configuration';
import {
  AUTH_STRATEGY_KEY,
  type AuthStrategyType,
} from '../common/decorators/auth-strategy.decorator';
import { IS_PUBLIC_KEY } from '../common/decorators/is-public.decorator';
import { OPTIONAL_AUTH_KEY } from '../common/decorators/optional-auth.decorator';
import { AppUtilities } from '../common/app.utilities';
import { PrismaService } from '../database/prisma.service';
import type { AuthenticatedRequest } from './authenticated-request';
import { AuthTokenStore } from './auth-token.store';
import { AUTH_TOKEN_TYPE } from './auth.constants';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
    private readonly tokens: AuthTokenStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const optionalAuth = this.reflector.getAllAndOverride<boolean>(
      OPTIONAL_AUTH_KEY,
      targets,
    );
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets) &&
      !optionalAuth
    ) {
      return true;
    }

    const strategy =
      this.reflector.getAllAndOverride<AuthStrategyType>(
        AUTH_STRATEGY_KEY,
        targets,
      ) ?? AUTH_TOKEN_TYPE.ACCESS;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^Bearer\s+(\S+)$/i.exec(
      request.headers.authorization ?? '',
    )?.[1];
    if (!token) {
      if (optionalAuth && !request.headers.authorization) return true;
      throw new UnauthorizedException();
    }

    let payload: unknown;
    try {
      payload = await this.jwt.verifyAsync(token, {
        secret:
          strategy === AUTH_TOKEN_TYPE.REFRESH
            ? this.config.get('jwt.refreshSecret', { infer: true })
            : this.config.get('jwt.accessSecret', { infer: true }),
        algorithms: ['HS256'],
      });
    } catch (error) {
      if (error instanceof JsonWebTokenError) throw new UnauthorizedException();
      throw error;
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      !('sub' in payload) ||
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      !('type' in payload) ||
      payload.type !== strategy ||
      !('exp' in payload) ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      !('ver' in payload) ||
      !Number.isInteger(payload.ver)
    ) {
      throw new UnauthorizedException();
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        isActive: true,
        emailVerified: true,
        isSuspended: true,
        tokenVersion: true,
        termsVersion: true,
        isSuperAdmin: true,
        roles: { select: { name: true, scopes: { select: { name: true } } } },
        permissionProfiles: { select: { scopes: { select: { name: true } } } },
        member: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            photoUrl: true,
            onboardedAt: true,
          },
        },
      },
    });
    if (
      !user?.isActive ||
      !user.emailVerified ||
      user.isSuspended ||
      payload.ver !== user.tokenVersion
    ) {
      throw new UnauthorizedException();
    }

    if (strategy === AUTH_TOKEN_TYPE.REFRESH) {
      if (
        !('sid' in payload) ||
        typeof payload.sid !== 'string' ||
        !payload.sid
      ) {
        throw new UnauthorizedException();
      }
      const tokenHash = AppUtilities.hashRefreshToken(token);
      if (!(await this.tokens.hasSession(user.id, payload.sid, tokenHash)))
        throw new UnauthorizedException();
      request.refreshSession = { id: payload.sid, tokenHash };
    }

    request.user = user.isSuperAdmin
      ? {
          ...user,
          availableScopes: await this.prisma.scope.findMany({
            select: { name: true },
          }),
        }
      : user;
    return true;
  }
}
