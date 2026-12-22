import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration';
import type { PrismaService } from '../database/prisma.service';
import { AuthGuard } from './auth.guard';
import type { AuthTokenStore } from './auth-token.store';

const SECRET = 'test-access-secret';
const jwt = new JwtService();
const user = {
  id: 'u1',
  isActive: true,
  emailVerified: true,
  isSuspended: false,
  tokenVersion: 2,
  isSuperAdmin: false,
  roles: [],
};

async function attempt(
  authorization: string | undefined,
  found: Partial<typeof user> | null = user,
) {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(found && { ...user, ...found }),
    },
  };
  const config = { get: () => SECRET };
  const guard = new AuthGuard(
    new Reflector(),
    jwt,
    config as unknown as ConfigService<AppConfig, true>,
    prisma as unknown as PrismaService,
    {} as AuthTokenStore,
  );
  const response = { locals: {} as Record<string, unknown> };
  const context = {
    getHandler: () => attempt,
    getClass: () => AuthGuard,
    switchToHttp: () => ({
      getRequest: () => ({ headers: { authorization } }),
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  try {
    await guard.canActivate(context);
    return 'allowed';
  } catch (error) {
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).message).toBe('Unauthorized');
    return response.locals.logReason;
  }
}

const token = (claims: object, expiresIn: number = 60) =>
  `Bearer ${jwt.sign({ sub: 'u1', type: 'access', ver: 2, ...claims }, { secret: SECRET, expiresIn })}`;

describe('AuthGuard', () => {
  it('lets a valid access token through', async () => {
    await expect(attempt(token({}))).resolves.toBe('allowed');
  });

  it('notes why a request was refused, for the log only', async () => {
    await expect(attempt(undefined)).resolves.toBe('no access token');
    await expect(attempt('Basic abc')).resolves.toBe(
      'Authorization header is not a Bearer token',
    );
    await expect(attempt(token({}, -10))).resolves.toBe('access token expired');
    await expect(attempt('Bearer not-a-jwt')).resolves.toMatch(
      /^invalid access token: /,
    );
    await expect(attempt(token({ type: 'refresh' }))).resolves.toBe(
      'refresh token sent where access expected',
    );
    await expect(attempt(token({ ver: undefined }))).resolves.toBe(
      'access token is missing claims',
    );
    await expect(attempt(token({}), null)).resolves.toBe('account not found');
    await expect(attempt(token({}), { isSuspended: true })).resolves.toBe(
      'account suspended',
    );
    await expect(attempt(token({}), { tokenVersion: 3 })).resolves.toBe(
      'access token revoked: password changed or account updated',
    );
  });
});
