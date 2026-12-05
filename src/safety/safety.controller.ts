import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  CreateReportDto,
  ReportQueryDto,
  ResolveReportDto,
} from './safety.dto';
import { REPORTS_SCOPE, SafetyService } from './safety.service';

const object = { type: 'object' as const };

@ApiTags('Reports and blocking')
@ApiBearerAuth()
@Controller()
export class SafetyController {
  constructor(private readonly safety: SafetyService) {}

  @Post('reports')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiEnvelope(201, object)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Report a post, comment or person',
    description:
      'Sends it to the admins who review reports. Reporting the same thing again is accepted and changes nothing.',
  })
  report(@Req() request: RequestWithUser, @Body() dto: CreateReportDto) {
    return this.safety.report(request.user.id, dto);
  }

  @Get('reports/admin')
  @ApiEnvelope(200, object)
  @ApiErrors(403)
  @ApiOperation({
    summary: 'List reports',
    description: 'Open reports oldest first, or resolved ones newest first.',
  })
  @AdminScopes(REPORTS_SCOPE)
  list(@Query() query: ReportQueryDto) {
    return this.safety.list(query);
  }

  @Patch('reports/admin/:id')
  @Audit('report_resolve')
  @ApiEnvelope(200, object)
  @ApiErrors(400, 403, 404, 409)
  @ApiOperation({
    summary: 'Deal with a report',
    description:
      'Optionally removes the content and suspends the person (which needs member:suspend), then closes this and any other open reports of the same thing.',
  })
  @AdminScopes(REPORTS_SCOPE)
  async resolve(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveReportDto,
  ) {
    const { label, result } = await this.safety.resolve(request.user, id, dto);
    request.auditTarget = label;
    return result;
  }

  @Get('blocks')
  @ApiEnvelope(200, { type: 'array', items: object })
  @ApiOperation({ summary: 'People you have blocked' })
  blocked(@Req() request: RequestWithUser) {
    return this.safety.blocked(request.user.id);
  }

  @Put('blocks/:memberId')
  @ApiEnvelope(200, object)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Block someone',
    description:
      "Hides their posts, replies and comments from you. They aren't told.",
  })
  block(
    @Req() request: RequestWithUser,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.safety.block(request.user.id, memberId);
  }

  @Delete('blocks/:memberId')
  @HttpCode(200)
  @ApiEnvelope(200, object)
  @ApiOperation({ summary: 'Unblock someone' })
  unblock(
    @Req() request: RequestWithUser,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.safety.unblock(request.user.id, memberId);
  }
}
