import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { HealthService } from './health.service';

@IsPublic()
@ApiTags('Health')
@ApiErrors(500)
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  @ApiOperation({ summary: 'Check process liveness' })
  @ApiEnvelope(200, {
    type: 'object',
    required: ['status'],
    properties: { status: { type: 'string', enum: ['ok'] } },
  })
  getLiveness() {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Check database and Redis readiness' })
  @ApiErrors(503)
  @ApiEnvelope(200, {
    type: 'object',
    required: ['status', 'checks'],
    properties: {
      status: { type: 'string', enum: ['ok'] },
      checks: {
        type: 'object',
        required: ['database', 'redis'],
        properties: {
          database: { type: 'string', enum: ['up'] },
          redis: { type: 'string', enum: ['up'] },
        },
      },
    },
  })
  checkReadiness() {
    return this.healthService.checkReadiness();
  }
}
