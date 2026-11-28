import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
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
  @IsPublic()
  years() {
    return this.manual.years(this.type);
  }

  @Get('lessons')
  @IsPublic()
  list(@Query() query: ManualLessonQueryDto) {
    return this.manual.list(this.type, query.startYear);
  }

  @Post('lessons')
  @Scopes('manuals:manage')
  create(@Req() request: RequestWithUser, @Body() dto: CreateManualLessonDto) {
    this.requireAdmin(request);
    return this.manual.create(this.type, dto);
  }

  @Patch('lessons/:id')
  @Scopes('manuals:manage')
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateManualLessonDto,
  ) {
    this.requireAdmin(request);
    return this.manual.update(this.type, id, dto);
  }

  @Delete('lessons/:id')
  @Scopes('manuals:manage')
  remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.requireAdmin(request);
    return this.manual.remove(this.type, id);
  }

  private requireAdmin(request: RequestWithUser) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
  }
}

@Controller('fellowship-manual')
export class FellowshipManualController extends ManualController {
  constructor(@Inject(ManualService) manual: ManualService) {
    super(manual, 'FELLOWSHIP');
  }
}

@Controller('sunday-school-manual')
export class SundaySchoolManualController extends ManualController {
  constructor(@Inject(ManualService) manual: ManualService) {
    super(manual, 'SUNDAY_SCHOOL');
  }
}
