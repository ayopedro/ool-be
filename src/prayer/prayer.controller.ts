import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  ArchivePrayerRequestDto,
  CreatePrayerRequestDto,
  ListPrayerRequestsDto,
} from './prayer.dto';
import { PrayerService } from './prayer.service';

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
  archivedAt: { type: 'string', format: 'date-time', nullable: true },
  prayedCount: { type: 'integer' },
  prayedByMe: { type: 'boolean' },
});

@ApiTags('Prayer')
@Controller('prayer-requests')
export class PrayerController {
  constructor(@Inject(PrayerService) private readonly service: PrayerService) {}

  @Post()
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  @HttpCode(202)
  @ApiOperation({
    summary: 'Share a prayer request',
    description:
      'Open to everyone, signed in or not. Requests appear on the intercessors department prayer wall.',
  })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429, 500)
  create(@Body() dto: CreatePrayerRequestDto) {
    return this.service.create(dto);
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

  @Patch(':id/archive')
  @ApiOperation({
    summary: 'Archive or restore a prayer request',
    description: 'Department leader or super admin only.',
  })
  @ApiEnvelope(
    200,
    object({
      archivedAt: { type: 'string', format: 'date-time', nullable: true },
    }),
  )
  @ApiErrors(400, 401, 403, 404)
  archive(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ArchivePrayerRequestDto,
  ) {
    return this.service.setArchived(request.user, id, dto.archived);
  }
}
