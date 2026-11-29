import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { COUNSELLING_READ_SCOPE } from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  CreateCounsellingRequestDto,
  ListCounsellingRequestsDto,
} from './counselling.dto';
import { CounsellingService } from './counselling.service';

const counsellingRequest = object({
  id: { type: 'string', format: 'uuid' },
  email: { type: 'string', format: 'email' },
  name: { type: 'string', nullable: true },
  message: { type: 'string', nullable: true },
  createdAt: { type: 'string', format: 'date-time' },
});

@ApiTags('Counselling')
@Controller('counselling/requests')
export class CounsellingController {
  constructor(
    @Inject(CounsellingService) private readonly service: CounsellingService,
  ) {}

  @Post()
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  @HttpCode(202)
  @ApiOperation({ summary: 'Request counselling follow-up' })
  @ApiEnvelope(202, nullData)
  @ApiErrors(400, 429, 500)
  create(@Body() dto: CreateCounsellingRequestDto) {
    return this.service.create(dto);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @AdminScopes(COUNSELLING_READ_SCOPE)
  @ApiOperation({
    summary: 'List counselling requests',
    description:
      'Requires the super admin or an admin with counselling:read in an explicitly assigned permission profile.',
  })
  @ApiEnvelope(
    200,
    object({
      items: array(counsellingRequest),
      nextOffset: { type: 'integer', nullable: true },
    }),
  )
  @ApiErrors(400, 401, 403, 500)
  list(@Query() query: ListCounsellingRequestsDto) {
    return this.service.list(query);
  }
}
