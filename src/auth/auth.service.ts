import {
  BadRequestException,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client } from 'google-auth-library';
import { GaxiosError } from 'gaxios';
import * as argon2 from 'argon2';
import { maxLength } from 'class-validator';
import { randomBytes, randomUUID } from 'node:crypto';
import type { AppConfig } from '../config/configuration';
import { AppUtilities } from '../common/app.utilities';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { presentUser, type AuthenticatedUser } from './authenticated-request';
import { AuthTokenStore } from './auth-token.store';
import { AuditService } from '../audit/audit.service';
import { ukNow } from '../common/uk-time';
import {
  addOwnerToCommunities,
  lockOwnerMemberships,
} from '../members/owner-memberships';
import { isDisposableEmail } from './disposable-email';
import type { LoginDto } from './login.dto';
import {
  ACCESS_TTL_SECONDS,
  AUTH_TOKEN_TYPE,
  PASSWORD_HASH_OPTIONS,
  REFRESH_TTL_SECONDS,
} from './auth.constants';

@Injectable()
export class AuthService implements OnModuleInit {
  private dummyPasswordHash: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly google: OAuth2Client,
    private readonly tokens: AuthTokenStore,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit() {
    this.dummyPasswordHash = await argon2.hash(
      randomBytes(32),
      PASSWORD_HASH_OPTIONS,
    );
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
      select: {
        id: true,
        email: true,
        isActive: true,
        emailVerified: true,
        isSuspended: true,
        tokenVersion: true,
        termsVersion: true,
        isSuperAdmin: true,
        passwordHash: true,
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
    const valid = await argon2.verify(
      user?.passwordHash ?? this.dummyPasswordHash,
      dto.password,
    );
    if (
      !user?.isActive ||
      !user.emailVerified ||
      user.isSuspended ||
      !user.passwordHash ||
      !valid ||
      this.isBlockedEmail(user.email)
    ) {
      // Why it failed, for admins helping someone who's stuck. Not awaited, so a known email
      // takes no longer to refuse than an unknown one.
      if (user)
        void this.audit.record('login_failed', user.id, {
          label: !user.emailVerified
            ? 'Email not verified yet'
            : !user.passwordHash
              ? 'No password set (signs in with Google, or sign-up not finished)'
              : !user.isActive
                ? 'Account not active'
                : user.isSuspended
                  ? 'Account suspended'
                  : !valid
                    ? 'Wrong password'
                    : 'Email address not accepted',
          privateGroup: false,
        });
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.createSession(user);
  }

  async googleLogin(idToken: string) {
    let payload;
    try {
      const ticket = await this.google.verifyIdToken({
        idToken,
        audience: this.config.get('auth.googleClientId', { infer: true }),
      });
      payload = ticket.getPayload();
    } catch (error) {
      if (error instanceof GaxiosError) throw error;
      if (!(error instanceof Error)) throw error;
      throw new UnauthorizedException('Invalid Google token');
    }
    if (!payload?.sub || !payload.email || !payload.email_verified) {
      throw new UnauthorizedException('Invalid Google token');
    }
    const email = payload.email.trim().toLowerCase();
    if (this.isBlockedEmail(email))
      throw new UnauthorizedException('Unable to sign in with Google');
    const selection = {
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
    } as const;
    let user = await this.prisma.user.findUnique({
      where: { googleSubject: payload.sub },
      select: selection,
    });
    if (!user) {
      const existing = await this.prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existing)
        throw new UnauthorizedException('Unable to sign in with Google');
      if (
        (payload.given_name && !maxLength(payload.given_name, 30)) ||
        (payload.family_name && !maxLength(payload.family_name, 30))
      ) {
        throw new BadRequestException(
          'Google account names must be at most 30 characters',
        );
      }
      try {
        user = await this.prisma.user.create({
          data: {
            email,
            googleSubject: payload.sub,
            emailVerified: true,
            roles: { connect: { name: 'member' } },
            ...(payload.given_name && payload.family_name
              ? {
                  member: {
                    create: {
                      firstName: payload.given_name,
                      lastName: payload.family_name,
                    },
                  },
                }
              : {}),
          },
          select: selection,
        });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        ) {
          throw error;
        }
        throw new UnauthorizedException('Unable to sign in with Google');
      }
      await this.audit.record('signup_google', user.id, {
        privateGroup: false,
      });
    }
    if (
      !user.isActive ||
      !user.emailVerified ||
      user.isSuspended ||
      this.isBlockedEmail(user.email)
    )
      throw new UnauthorizedException();
    return this.createSession(user);
  }

  private isBlockedEmail(email: string): boolean {
    return (
      this.config.get('app.environment', { infer: true }) === 'production' &&
      isDisposableEmail(email)
    );
  }

  /** Notes that someone used the app today, for active-member statistics. Never fails a sign-in. */
  private async markActive(userId: string) {
    try {
      await this.prisma.userActiveDay.createMany({
        data: [{ userId, date: ukNow().date }],
        skipDuplicates: true,
      });
    } catch {
      // Statistics only.
    }
  }

  /** The account owner belongs to every group and department, including ones added since. */
  private async joinEverything(userId: string) {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await lockOwnerMemberships(tx);
          await addOwnerToCommunities(tx, userId);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch {
      // Tried again at the next sign-in; never blocks signing in.
    }
  }

  private async createSession(user: AuthenticatedUser) {
    const sessionId = randomUUID();
    const tokens = await this.createTokens(
      user.id,
      sessionId,
      user.tokenVersion,
    );
    await this.tokens.createSession(
      user.id,
      sessionId,
      AppUtilities.hashRefreshToken(tokens.refreshToken),
    );
    const updated = await this.prisma.user.updateMany({
      where: {
        id: user.id,
        tokenVersion: user.tokenVersion,
        isActive: true,
        emailVerified: true,
        isSuspended: false,
      },
      data: { lastLogin: new Date() },
    });
    if (updated.count !== 1) {
      await this.tokens.deleteSession(
        user.id,
        sessionId,
        AppUtilities.hashRefreshToken(tokens.refreshToken),
      );
      throw new UnauthorizedException();
    }
    await this.audit.record('login', user.id);
    await this.markActive(user.id);
    if (user.isSuperAdmin) await this.joinEverything(user.id);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: presentUser(
        user.isSuperAdmin
          ? {
              ...user,
              availableScopes: await this.prisma.scope.findMany({
                select: { name: true },
              }),
            }
          : user,
      ),
    };
  }

  async refresh(
    userId: string,
    sessionId: string,
    previousHash: string,
    tokenVersion: number,
  ) {
    const tokens = await this.createTokens(userId, sessionId, tokenVersion);
    const rotated = await this.tokens.rotateSession(
      userId,
      sessionId,
      previousHash,
      AppUtilities.hashRefreshToken(tokens.refreshToken),
    );
    if (!rotated) throw new UnauthorizedException();
    await this.markActive(userId);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async logout(userId: string, sessionId: string, tokenHash: string) {
    if (!(await this.tokens.deleteSession(userId, sessionId, tokenHash)))
      throw new UnauthorizedException();
    await this.audit.record('logout', userId);
  }

  private async createTokens(
    userId: string,
    sessionId: string,
    tokenVersion: number,
  ) {
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(
        { sub: userId, type: AUTH_TOKEN_TYPE.ACCESS, ver: tokenVersion },
        {
          secret: this.config.get('jwt.accessSecret', { infer: true }),
          algorithm: 'HS256',
          expiresIn: ACCESS_TTL_SECONDS,
        },
      ),
      this.jwt.signAsync(
        {
          sub: userId,
          type: AUTH_TOKEN_TYPE.REFRESH,
          ver: tokenVersion,
          sid: sessionId,
          jti: randomUUID(),
        },
        {
          secret: this.config.get('jwt.refreshSecret', { infer: true }),
          algorithm: 'HS256',
          expiresIn: REFRESH_TTL_SECONDS,
        },
      ),
    ]);
    return {
      accessToken,
      refreshToken,
    };
  }
}
