import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { array, manualLesson, manualYear } from '../common/swagger-models';
import type { ManualType } from '../generated/prisma/client';
import {
  CreateManualLessonDto,
  ManualLessonQueryDto,
  UpdateManualLessonDto,
} from './manual.dto';
import { ManualService } from './manual.service';

export abstract class ManualController {
  constructor(
    private readonly manual: ManualService,
    private readonly type: ManualType,
  ) {}

  @Get('years')
  @ApiEnvelope(200, array(manualYear))
  @ApiOperation({ summary: 'List manual years' })
  @IsPublic()
  years() {
    return this.manual.years(this.type);
  }

  @Get('lessons')
  @ApiEnvelope(200, array(manualLesson))
  @ApiErrors(400)
  @ApiOperation({ summary: 'List manual lessons' })
  @IsPublic()
  list(@Query() query: ManualLessonQueryDto) {
    return this.manual.list(this.type, query.startYear);
  }

  @Post('lessons')
  @Audit('manual_lesson_create')
  @ApiEnvelope(201, manualLesson)
  @ApiErrors(400)
  @ApiOperation({
    summary: 'Create a manual lesson',
    description: 'Requires the admin role.',
  })
  @AdminScopes('manuals:manage')
  create(@Req() request: RequestWithUser, @Body() dto: CreateManualLessonDto) {
    return this.manual.create(this.type, dto);
  }

  @Patch('lessons/:id')
  @Audit('manual_lesson_update')
  @ApiEnvelope(200, manualLesson)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Update a manual lesson',
    description: 'Requires the admin role.',
  })
  @AdminScopes('manuals:manage')
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateManualLessonDto,
  ) {
    return this.manual.update(this.type, id, dto);
  }

  @Delete('lessons/:id')
  @Audit('manual_lesson_delete')
  @ApiOperation({
    summary: 'Delete a manual lesson',
    description: 'Requires the admin role.',
  })
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 404)
  @AdminScopes('manuals:manage')
  remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.manual.remove(this.type, id);
  }
}

@ApiTags('Fellowship manual')
@Controller('fellowship-manual')
export class FellowshipManualController extends ManualController {
  constructor(@Inject(ManualService) manual: ManualService) {
    super(manual, 'FELLOWSHIP');
  }
}

@ApiTags('Sunday school manual')
@Controller('sunday-school-manual')
export class SundaySchoolManualController extends ManualController {
  constructor(@Inject(ManualService) manual: ManualService) {
    super(manual, 'SUNDAY_SCHOOL');
  }
}
