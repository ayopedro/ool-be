import { SetMetadata } from '@nestjs/common';
import type { AuditAction } from './audit.service';

export const AUDIT_ACTION_KEY = 'auditAction';

export const Audit = (action: AuditAction) =>
  SetMetadata(AUDIT_ACTION_KEY, action);
