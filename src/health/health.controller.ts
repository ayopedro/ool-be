import { Controller, Get } from '@nestjs/common';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { HealthService } from './health.service';

@IsPublic()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  getLiveness() {
    return { status: 'ok' };
  }

  @Get('ready')
  checkReadiness() {
    return this.healthService.checkReadiness();
  }
}
