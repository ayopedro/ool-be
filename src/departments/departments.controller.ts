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
} from '@nestjs/common';
import type { RequestWithUser } from '../auth/authenticated-request';
import { Scopes } from '../common/decorators/scopes.decorator';
import {
  CreateDepartmentDto,
  DepartmentListQuery,
  UpdateDepartmentDto,
} from './departments.dto';
import { DepartmentsService } from './departments.service';

@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  list(@Req() req: RequestWithUser, @Query() query: DepartmentListQuery) {
    return this.departments.list(req.user, query.archived === 'true');
  }

  @Get(':id')
  get(@Req() req: RequestWithUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.departments.get(req.user, { id });
  }

  @Get('by-slug/:slug')
  getBySlug(@Req() req: RequestWithUser, @Param('slug') slug: string) {
    return this.departments.get(req.user, { slug });
  }

  @Post()
  @Scopes('departments:create')
  create(@Body() dto: CreateDepartmentDto) {
    return this.departments.create(dto);
  }

  @Patch(':id')
  @Scopes('departments:edit')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.departments.update(id, dto);
  }

  @Put(':id/archive')
  @Scopes('departments:archive')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.setArchived(id, true);
  }

  @Put(':id/restore')
  @Scopes('departments:archive')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.setArchived(id, false);
  }

  @Put(':id/members/:memberId')
  @Scopes('departments:manage-members')
  addMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.addMember(id, memberId);
  }

  @Delete(':id/members/:memberId')
  @HttpCode(200)
  @Scopes('departments:manage-members')
  removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.removeMember(id, memberId);
  }
}
