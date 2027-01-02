import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessController } from '../access/access.controller';
import { AccessService } from '../access/access.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { PrismaService } from '../database/prisma.service';
import { FellowshipManualController } from '../fellowships/manual.controller';
import { ManualService } from '../fellowships/manual.service';
import { GroupsController } from '../groups/groups.controller';
import { GroupsService } from '../groups/groups.service';
import { AuthEmailSettingsController } from '../messaging/auth-email-settings.controller';
import { AuthEmailSettingsService } from '../messaging/auth-email-settings.service';
import { AuditInterceptor } from './audit.interceptor';
import { AuditService } from './audit.service';

describe('mutation audit events', () => {
  let app: INestApplication;
  const createAudit = vi.fn();
  const logError = vi.fn();
  const createGroup = vi.fn();
  const getGroup = vi.fn();
  const updateAccess = vi.fn();
  const saveSettings = vi.fn();
  const deleteLesson = vi.fn();
  const id = '1c6de671-a0c3-478c-9d2b-027f3c397df7';

  beforeEach(async () => {
    vi.resetAllMocks();
    createAudit.mockResolvedValue({});
    const module = await Test.createTestingModule({
      controllers: [
        GroupsController,
        AccessController,
        AuthEmailSettingsController,
        FellowshipManualController,
      ],
      providers: [
        {
          provide: GroupsService,
          useValue: { create: createGroup, get: getGroup },
        },
        { provide: AccessService, useValue: { update: updateAccess } },
        { provide: AuthEmailSettingsService, useValue: { save: saveSettings } },
        { provide: ManualService, useValue: { remove: deleteLesson } },
      ],
    }).compile();
    app = module.createNestApplication();
    const guard: CanActivate = {
      canActivate(context: ExecutionContext) {
        const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (req.headers.authorization !== 'Bearer test')
          throw new UnauthorizedException();
        req.user = {
          id: 'actor-1',
          roles: [{ name: 'admin', scopes: [] }],
          email: 'private@example.test',
          isActive: true,
          emailVerified: true,
          tokenVersion: 0,
          member: null,
        };
        return true;
      },
    };
    const logger = { error: logError } as unknown as Logger;
    const audit = new AuditService(
      {
        auditEvent: { create: createAudit },
        group: { findFirst: vi.fn().mockResolvedValue(null) },
      } as unknown as PrismaService,
      logger,
    );
    app.useGlobalGuards(guard);
    app.useGlobalInterceptors(
      new AuditInterceptor(module.get(Reflector), audit, logger),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('records successful create, update and delete operations for the actor', async () => {
    createGroup.mockResolvedValue({ id, name: 'Choir' });
    updateAccess.mockResolvedValue({ id });
    deleteLesson.mockResolvedValue(undefined);
    await request(app.getHttpServer())
      .post('/groups')
      .set('Authorization', 'Bearer test')
      .send({ name: 'group' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/access/profiles/${id}`)
      .set('Authorization', 'Bearer test')
      .send({ name: 'profile' })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/fellowship-manual/lessons/${id}`)
      .set('Authorization', 'Bearer test')
      .expect(200);
    expect(createAudit.mock.calls).toEqual([
      [
        {
          data: {
            action: 'group_create',
            userId: 'actor-1',
            targetId: id,
            targetLabel: 'Choir',
          },
        },
      ],
      [
        {
          data: {
            action: 'access_profile_update',
            userId: 'actor-1',
            targetId: id,
          },
        },
      ],
      [
        {
          data: {
            action: 'manual_lesson_delete',
            userId: 'actor-1',
            targetId: id,
          },
        },
      ],
    ]);
  });

  it('does not audit reads, rejected requests, or failed writes', async () => {
    getGroup.mockResolvedValue({ id });
    createGroup.mockRejectedValue(new Error('write failed'));
    await request(app.getHttpServer())
      .get(`/groups/${id}`)
      .set('Authorization', 'Bearer test')
      .expect(200);
    await request(app.getHttpServer()).post('/groups').send({}).expect(401);
    await request(app.getHttpServer())
      .patch('/access/profiles/not-a-uuid')
      .set('Authorization', 'Bearer test')
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post('/groups')
      .set('Authorization', 'Bearer test')
      .send({})
      .expect(500);
    expect(createAudit).not.toHaveBeenCalled();
  });

  it('does not include secrets and preserves successful writes if auditing fails', async () => {
    saveSettings.mockResolvedValue({ apiKeyConfigured: true });
    createAudit.mockRejectedValue(new Error('secret database detail'));
    await request(app.getHttpServer())
      .put('/settings/auth-email')
      .set('Authorization', 'Bearer test')
      .send({ apiKey: 'secret-api-key', password: 'secret-password' })
      .expect(200);
    expect(createAudit).toHaveBeenCalledWith({
      data: { action: 'auth_email_settings_update', userId: 'actor-1' },
    });
    expect(logError).toHaveBeenCalledWith(
      'Failed to write audit event: auth_email_settings_update',
      'AuditService',
    );
  });
});
