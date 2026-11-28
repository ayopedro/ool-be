import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  COUNSELLING_READ_SCOPE,
  type RequestWithUser,
} from '../auth/authenticated-request';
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
  @ApiOperation({
    summary: 'List counselling requests',
    description:
      'Requires an explicitly assigned admin permission profile with counselling:read.',
  })
  @ApiEnvelope(
    200,
    object({
      items: array(counsellingRequest),
      nextOffset: { type: 'integer', nullable: true },
    }),
  )
  @ApiErrors(400, 401, 403, 500)
  list(
    @Req() request: RequestWithUser,
    @Query() query: ListCounsellingRequestsDto,
  ) {
    if (
      request.user.role.name !== 'admin' ||
      !request.user.permissionProfile?.scopes.some(
        (scope) => scope.name === COUNSELLING_READ_SCOPE,
      )
    ) {
      throw new ForbiddenException();
    }
    return this.service.list(query);
  }
}
