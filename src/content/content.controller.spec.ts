import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { ScopesGuard } from '../auth/scopes.guard';
import { ContentController } from './content.controller';

function admin(scopes: string[]): AuthenticatedUser {
  return {
    id: 'u',
    email: 'u@example.test',
    isActive: true,
    emailVerified: true,
    tokenVersion: 0,
    roles: [{ name: 'admin', scopes: [] }],
    permissionProfiles: [{ scopes: scopes.map((name) => ({ name })) }],
    member: null,
  } as unknown as AuthenticatedUser;
}

function allowed(
  handler: (...args: never[]) => unknown,
  user: AuthenticatedUser,
) {
  const context = {
    getHandler: () => handler as () => void,
    getClass: () => ContentController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
  try {
    return new ScopesGuard(new Reflector()).canActivate(context);
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

describe('content approval scopes', () => {
  const proto = ContentController.prototype;
  const writer = admin(['announcements:write', 'events:write']);
  const publisher = admin(['content:publish']);

  it.each([proto.publish, proto.reject, proto.publishEvent, proto.rejectEvent])(
    'lets only content:publish holders publish or reject',
    (handler) => {
      expect(allowed(handler, writer)).toBe(false);
      expect(allowed(handler, publisher)).toBe(true);
    },
  );

  it.each([proto.submit, proto.submitEvent])(
    'lets write-scope holders submit for approval',
    (handler) => {
      expect(allowed(handler, writer)).toBe(true);
      expect(allowed(handler, publisher)).toBe(false);
    },
  );

  it('lets approvers see the pending queues', () => {
    expect(allowed(proto.drafts, publisher)).toBe(true);
    expect(allowed(proto.pendingEvents, publisher)).toBe(true);
  });
});
