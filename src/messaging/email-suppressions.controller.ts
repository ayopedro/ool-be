import { Controller, Delete, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { EmailSuppressionService } from './email-suppression.service';
import { SuppressionQueryDto } from './email-suppressions.dto';

const suppression = object({
  email: { type: 'string' },
  reason: { type: 'string', enum: ['BOUNCE', 'COMPLAINT'] },
  detail: { type: 'string', nullable: true },
  createdAt: { type: 'string', format: 'date-time' },
  updatedAt: { type: 'string', format: 'date-time' },
});

@ApiTags('Email settings')
@ApiBearerAuth('access-token')
@ApiErrors(400, 401, 403)
@Controller('settings/email-suppressions')
@AdminScopes('email-settings:manage')
export class EmailSuppressionsController {
  constructor(private readonly suppressions: EmailSuppressionService) {}

  @Get()
  @ApiOperation({
    summary: 'List addresses email no longer goes to',
    description: 'From Amazon SES hard bounces and complaints, newest first.',
  })
  @ApiEnvelope(
    200,
    object({
      data: array(suppression),
      total: { type: 'integer' },
      page: { type: 'integer' },
      pageSize: { type: 'integer' },
      totalPages: { type: 'integer' },
    }),
  )
  list(@Query() query: SuppressionQueryDto) {
    return this.suppressions.list(query.page ?? 1, query.search);
  }

  @Delete(':email')
  @Audit('email_suppression_remove')
  @ApiOperation({ summary: 'Let email go to an address again' })
  @ApiEnvelope(200, object({ email: { type: 'string' } }))
  @ApiErrors(404)
  remove(@Param('email') email: string) {
    return this.suppressions.remove(email);
  }
}
