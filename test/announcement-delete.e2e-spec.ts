import { INestApplication, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuditService } from '../src/audit/audit.service';
import { AuthTokenStore } from '../src/auth/auth-token.store';
import { ContentService } from '../src/content/content.service';
import { PrismaService } from '../src/database/prisma.service';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

const userId = '8d1ba26f-d08f-4f4f-9f8c-f2f58ce914a1';
const id = '151f83eb-468b-4fc7-a968-07bb25e27e16';
const bearer = `Bearer ${sign({ sub: userId, type: 'access', ver: 0 }, 'test-access-secret', { expiresIn: '5m' })}`;

describe('delete announcement endpoint', () => {
  let app: INestApplication;
  const findUser = vi.fn();
  const deleteAnnouncement = vi.fn();
  const recordAudit = vi.fn();

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    vi.resetAllMocks();
    findUser.mockResolvedValue({
      id: userId,
      isActive: true,
      emailVerified: true,
      isSuspended: false,
      tokenVersion: 0,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: { scopes: [{ name: 'announcements:write' }] },
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({ user: { findUnique: findUser } })
      .overrideProvider(ContentService)
      .useValue({ deleteAnnouncement })
      .overrideProvider(AuditService)
      .useValue({ record: recordAudit })
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .overrideProvider(AuthTokenStore)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('enforces authentication, scope, admin role, and UUID validation', async () => {
    const server = app.getHttpServer();
    await request(server).delete(`/announcements/${id}`).expect(401);
    findUser.mockResolvedValueOnce({
      id: userId,
      isActive: true,
      emailVerified: true,
      isSuspended: false,
      tokenVersion: 0,
      roles: [{ name: 'admin', scopes: [] }],
      permissionProfile: { scopes: [] },
    });
    await request(server)
      .delete(`/announcements/${id}`)
      .set('Authorization', bearer)
      .expect(403);
    findUser.mockResolvedValueOnce({
      id: userId,
      isActive: true,
      emailVerified: true,
      isSuspended: false,
      tokenVersion: 0,
      roles: [{ name: 'member', scopes: [{ name: 'announcements:write' }] }],
    });
    await request(server)
      .delete(`/announcements/${id}`)
      .set('Authorization', bearer)
      .expect(403);
    await request(server)
      .delete('/announcements/invalid')
      .set('Authorization', bearer)
      .expect(400);
    expect(deleteAnnouncement).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
    const result = await request(server)
      .delete(`/announcements/${id}`)
      .set('Authorization', bearer)
      .expect(200);
    expect(result.body.data).toBeNull();
    expect(deleteAnnouncement).toHaveBeenCalledWith(id);
    expect(recordAudit).toHaveBeenCalledExactlyOnceWith(
      'announcement_delete',
      userId,
    );
    deleteAnnouncement.mockRejectedValueOnce(
      new NotFoundException('Announcement not found'),
    );
    await request(server)
      .delete(`/announcements/${id}`)
      .set('Authorization', bearer)
      .expect(404);
    expect(recordAudit).toHaveBeenCalledOnce();
  });
});
