import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JsonWebTokenError, TokenExpiredError } from 'jsonwebtoken';
import type { Response } from 'express';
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
import { noteLogReason } from '../logging/log-reason';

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
    const response = context.switchToHttp().getResponse<Response>();
    // The client only ever hears "Unauthorized"; the reason goes to the request's log line.
    const deny = (reason: string) => {
      noteLogReason(response, reason);
      return new UnauthorizedException();
    };
    const token = /^Bearer\s+(\S+)$/i.exec(
      request.headers.authorization ?? '',
    )?.[1];
    if (!token) {
      if (optionalAuth && !request.headers.authorization) return true;
      throw deny(
        request.headers.authorization
          ? 'Authorization header is not a Bearer token'
          : `no ${strategy} token`,
      );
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
      if (error instanceof TokenExpiredError)
        throw deny(`${strategy} token expired`);
      if (error instanceof JsonWebTokenError)
        throw deny(`invalid ${strategy} token: ${error.message}`);
      throw error;
    }

    if (
      payload &&
      typeof payload === 'object' &&
      'type' in payload &&
      payload.type !== strategy
    )
      throw deny(
        `${String(payload.type)} token sent where ${strategy} expected`,
      );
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
      throw deny(`${strategy} token is missing claims`);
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
    if (!user) throw deny('account not found');
    if (!user.isActive) throw deny('account not active');
    if (!user.emailVerified) throw deny('email not verified');
    if (user.isSuspended) throw deny('account suspended');
    // Bumped when the password changes or the account is suspended, ending every session.
    if (payload.ver !== user.tokenVersion)
      throw deny(
        `${strategy} token revoked: password changed or account updated`,
      );

    if (strategy === AUTH_TOKEN_TYPE.REFRESH) {
      if (
        !('sid' in payload) ||
        typeof payload.sid !== 'string' ||
        !payload.sid
      ) {
        throw deny('refresh token has no session');
      }
      const tokenHash = AppUtilities.hashRefreshToken(token);
      if (!(await this.tokens.hasSession(user.id, payload.sid, tokenHash)))
        throw deny(
          'session ended: signed out, expired or refresh token reused',
        );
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
