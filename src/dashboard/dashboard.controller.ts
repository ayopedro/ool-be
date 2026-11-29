import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithUser } from '../auth/authenticated-request';
import { adminDashboard } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(
    @Inject(DashboardService) private readonly dashboard: DashboardService,
  ) {}

  @Get('admin')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Admin overview',
    description:
      'Requires the admin role. Each section is included only when the admin has the matching permission.',
  })
  @ApiEnvelope(200, adminDashboard)
  @ApiErrors(401, 403)
  admin(@Req() request: RequestWithUser) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return this.dashboard.admin(request.user);
  }
}
