import {
  Controller,
  DefaultValuePipe,
  Get,
  Inject,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { array, auditEvent } from '../common/swagger-models';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { AuditService } from './audit.service';

@ApiTags('Audit')
@Controller('audit')
@AdminScopes('audit:read')
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @Get()
  @ApiEnvelope(200, array(auditEvent))
  @ApiErrors(400)
  @ApiQuery({
    name: 'limit',
    required: false,
    schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    schema: { type: 'integer', minimum: 0, maximum: 2147483647, default: 0 },
  })
  @ApiOperation({ summary: 'List audit events' })
  list(
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe)
    limit: number | undefined,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe)
    offset: number | undefined,
  ) {
    return this.audit.list(limit ?? 50, offset ?? 0);
  }
}
