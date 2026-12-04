import {
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { array, auditEvent } from '../common/swagger-models';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { AuditService } from './audit.service';
import type { RequestWithUser } from '../auth/authenticated-request';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

@ApiTags('Audit')
@Controller('audit')
@AdminScopes('audit:read')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiEnvelope(200, array(auditEvent))
  @ApiErrors(400)
  @ApiQuery({
    name: 'limit',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      default: DEFAULT_PAGE_SIZE,
    },
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    schema: { type: 'integer', minimum: 0, maximum: 2147483647, default: 0 },
  })
  @ApiQuery({
    name: 'action',
    required: false,
    schema: { type: 'string', pattern: '^[a-z_]{1,64}$' },
    description: 'Only this action, e.g. event_create.',
  })
  @ApiQuery({
    name: 'userId',
    required: false,
    schema: { type: 'string', format: 'uuid' },
    description: 'Only what this person did, including the pages they opened.',
  })
  @ApiOperation({
    summary: 'List audit events',
    description:
      'Newest first. Each event names who did it as first name and last initial. Page visits are left out unless you ask for one person or for page_view.',
  })
  list(
    @Query('limit', new DefaultValuePipe(DEFAULT_PAGE_SIZE), ParseIntPipe)
    limit: number | undefined,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe)
    offset: number | undefined,
    @Query('action') action: string | undefined,
    @Query('userId') userId: string | undefined,
    @Req() request: RequestWithUser,
  ) {
    return this.audit.list(
      limit ?? DEFAULT_PAGE_SIZE,
      offset ?? 0,
      action || undefined,
      request.user,
      userId || undefined,
    );
  }

  @Get('actions')
  @ApiOperation({ summary: 'Recorded audit actions and how often each occurs' })
  actions() {
    return this.audit.actions();
  }
}
