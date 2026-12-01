import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ApiErrors } from '../common/swagger-responses';
import { DepartmentsService } from '../departments/departments.service';
import { SaveRosterDto } from './rosters.dto';
import { RostersService } from './rosters.service';

@ApiTags('Department rotas')
@Controller('departments')
export class RostersController {
  constructor(
    @Inject(RostersService) private readonly rosters: RostersService,
    @Inject(DepartmentsService)
    private readonly departments: DepartmentsService,
  ) {}

  @Get(':id/rosters/:month')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'A department’s rota for a month (YYYY-MM)',
    description:
      'For its members, leader and admins who can view departments. Without a saved rota, a suggestion: last month’s roles and this month’s Sundays.',
  })
  @ApiErrors(400, 401, 403, 404)
  async get(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    if (!(await this.departments.canSeeEvents(request.user, id)))
      throw new ForbiddenException();
    return this.rosters.get(id, month);
  }

  @Put(':id/rosters/:month')
  @Audit('roster_save')
  @ApiOperation({
    summary: 'Save a department’s rota for a month',
    description:
      'For the department leader and admins who edit departments. With notify, everyone on it is told their duties.',
  })
  @ApiErrors(400, 401, 403, 404)
  async save(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
    @Body() dto: SaveRosterDto,
  ) {
    await this.departments.requireRosterManager(request.user, id);
    return this.rosters.save(id, month, dto, request.user.id);
  }

  @Delete(':id/rosters/:month')
  @HttpCode(200)
  @Audit('roster_delete')
  @ApiOperation({ summary: 'Delete a department’s rota for a month' })
  @ApiErrors(400, 401, 403, 404)
  async remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    await this.departments.requireRosterManager(request.user, id);
    await this.rosters.remove(id, month);
    return null;
  }
}
