import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { array, auditEvent } from '../common/swagger-models';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { AuditService } from './audit.service';
import type { RequestWithUser } from '../auth/authenticated-request';
import { AuditQueryDto } from './audit.dto';

@ApiTags('Audit')
@Controller('audit')
@AdminScopes('audit:read')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiEnvelope(200, array(auditEvent))
  @ApiErrors(400)
  @ApiOperation({
    summary: 'List audit events',
    description:
      'Newest first. Each event names who did it as first name and last initial. Page visits are left out unless you ask for one person or for page_view.',
  })
  list(@Query() query: AuditQueryDto, @Req() request: RequestWithUser) {
    return this.audit.list(
      query.limit,
      query.offset,
      query.action || undefined,
      request.user,
      query.userId || undefined,
    );
  }

  @Get('actions')
  @ApiOperation({ summary: 'Recorded audit actions and how often each occurs' })
  actions() {
    return this.audit.actions();
  }
}
