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
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithUser } from '../auth/authenticated-request';
import { Scopes } from '../common/decorators/scopes.decorator';
import {
  CreateDepartmentDto,
  DepartmentListQuery,
  UpdateDepartmentDto,
} from './departments.dto';
import { DepartmentsService } from './departments.service';

@ApiTags('Departments')
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @ApiOperation({ summary: 'List departments' })
  list(@Req() req: RequestWithUser, @Query() query: DepartmentListQuery) {
    return this.departments.list(req.user, query.archived === 'true');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a department by ID' })
  get(@Req() req: RequestWithUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.departments.get(req.user, { id });
  }

  @Get('by-slug/:slug')
  @ApiOperation({ summary: 'Get a department by slug' })
  getBySlug(@Req() req: RequestWithUser, @Param('slug') slug: string) {
    return this.departments.get(req.user, { slug });
  }

  @Post()
  @ApiOperation({ summary: 'Create a department' })
  @Scopes('departments:create')
  create(@Body() dto: CreateDepartmentDto) {
    return this.departments.create(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a department' })
  @Scopes('departments:edit')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.departments.update(id, dto);
  }

  @Put(':id/archive')
  @ApiOperation({ summary: 'Archive a department' })
  @Scopes('departments:archive')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.setArchived(id, true);
  }

  @Put(':id/restore')
  @ApiOperation({ summary: 'Restore a department' })
  @Scopes('departments:archive')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.setArchived(id, false);
  }

  @Put(':id/members/:memberId')
  @ApiOperation({ summary: 'Add a department member' })
  @Scopes('departments:manage-members')
  addMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.addMember(id, memberId);
  }

  @Delete(':id/members/:memberId')
  @ApiOperation({ summary: 'Remove a department member' })
  @HttpCode(200)
  @Scopes('departments:manage-members')
  removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.removeMember(id, memberId);
  }
}
