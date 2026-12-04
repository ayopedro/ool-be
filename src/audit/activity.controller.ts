import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { AuditService } from './audit.service';

export class PageVisitDto {
  @ApiProperty({ example: '/portal/departments', maxLength: 200 })
  @IsString()
  @MaxLength(200)
  path: string;
}

/** What signed-in people look at, so admins can see where someone got stuck. */
@ApiTags('Audit')
@Controller('activity')
export class ActivityController {
  constructor(private readonly audit: AuditService) {}

  @Post('visit')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 401)
  @ApiOperation({
    summary: 'Note a page visit',
    description:
      'Recorded in the audit log, once per page every ten minutes. Paths only, no query strings.',
  })
  async visit(@Req() request: RequestWithUser, @Body() dto: PageVisitDto) {
    await this.audit.visit(request.user.id, dto.path);
    return null;
  }
}
