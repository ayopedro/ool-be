import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { RequestWithUser } from '../auth/authenticated-request';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { CreatePrayerRequestDto, ListPrayerRequestsDto } from './prayer.dto';
import { PrayerService } from './prayer.service';
import { Audit } from '../audit/audit-action.decorator';

const access = object({
  canView: { type: 'boolean' },
  canManage: { type: 'boolean' },
});
const prayerRequest = object({
  id: { type: 'string', format: 'uuid' },
  displayName: { type: 'string', nullable: true },
  email: { type: 'string', format: 'email', nullable: true },
  message: { type: 'string' },
  createdAt: { type: 'string', format: 'date-time' },
  prayedCount: { type: 'integer' },
  prayedByMe: { type: 'boolean' },
});

@ApiTags('Prayer')
@Controller('prayer-requests')
export class PrayerController {
  constructor(private readonly service: PrayerService) {}

  @Post()
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @HttpCode(202)
  @ApiOperation({
    summary: 'Share a prayer request',
    description:
      'Open to everyone, signed in or not. Signed-in members are named from their profile unless they ask to stay anonymous. Requests appear on the intercessors department prayer wall.',
  })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429, 500)
  create(
    @Req() request: Partial<RequestWithUser>,
    @Body() dto: CreatePrayerRequestDto,
  ) {
    return this.service.create(dto, request.user);
  }

  @Get('access')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check prayer wall access for the current user' })
  @ApiEnvelope(200, access)
  access(@Req() request: RequestWithUser) {
    return this.service.access(request.user);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'List prayer wall requests',
    description:
      'Requires membership of the intercessors department, leading it, or super admin.',
  })
  @ApiEnvelope(
    200,
    object({
      access,
      items: array(prayerRequest),
      nextOffset: { type: 'integer', nullable: true },
    }),
  )
  @ApiErrors(400, 401, 403)
  list(@Req() request: RequestWithUser, @Query() query: ListPrayerRequestsDto) {
    return this.service.list(request.user, query);
  }

  @Audit('prayer_pray')
  @Put(':id/prayed')
  @ApiOperation({ summary: 'Mark that you prayed for a request' })
  @ApiEnvelope(
    200,
    object({
      prayedCount: { type: 'integer' },
      prayedByMe: { type: 'boolean' },
    }),
  )
  @ApiErrors(400, 401, 403, 404)
  pray(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setPrayed(request.user, id, true);
  }

  @Audit('prayer_unpray')
  @Delete(':id/prayed')
  @ApiOperation({ summary: 'Remove your prayed mark' })
  @ApiEnvelope(
    200,
    object({
      prayedCount: { type: 'integer' },
      prayedByMe: { type: 'boolean' },
    }),
  )
  @ApiErrors(400, 401, 403, 404)
  unpray(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setPrayed(request.user, id, false);
  }
}
