import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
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
import { GroupWallService } from '../groups/group-wall.service';
import { GroupsService } from '../groups/groups.service';
import { FellowshipsService } from '../fellowships/fellowships.service';
import { isAdminWith } from '../auth/authenticated-request';
import { TeamPermission } from '../generated/prisma/enums';
import { SaveRosterDto } from './rosters.dto';
import { RostersService } from './rosters.service';

const FELLOWSHIP_MANAGE = 'fellowships:manage';

@ApiTags('Rotas')
@Controller()
export class RostersController {
  constructor(
    private readonly rosters: RostersService,
    private readonly departments: DepartmentsService,
    private readonly groups: GroupsService,
    private readonly groupWalls: GroupWallService,
    private readonly fellowships: FellowshipsService,
  ) {}

  @Get('departments/:id/rosters/:month')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'A department’s rota for a month (YYYY-MM) or up to six (YYYY-MM..YYYY-MM)',
    description:
      'For its members, leader and admins who can view departments. Without a saved rota, a suggestion: last month’s roles and this month’s Sundays.',
  })
  @ApiErrors(400, 401, 403, 404)
  async getDepartment(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    if (!(await this.departments.canSeeEvents(request.user, id)))
      throw new ForbiddenException();
    return this.rosters.get({ kind: 'department', id }, month);
  }

  @Put('departments/:id/rosters/:month')
  @Audit('roster_save')
  @ApiOperation({
    summary: 'Save a department’s rota for a month or a span of months',
    description:
      'For workers in the department, its leader and admins who edit departments. With notify, everyone on it is told their duties.',
  })
  @ApiErrors(400, 401, 403, 404)
  async saveDepartment(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
    @Body() dto: SaveRosterDto,
  ) {
    await this.departments.requireRosterManager(request.user, id, true);
    return this.rosters.save(
      { kind: 'department', id },
      month,
      dto,
      request.user.id,
    );
  }

  @Delete('departments/:id/rosters/:month')
  @HttpCode(200)
  @Audit('roster_delete')
  @ApiOperation({
    summary: 'Delete a department’s rota for a month or a span of months',
  })
  @ApiErrors(400, 401, 403, 404)
  async removeDepartment(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    await this.departments.requireRosterManager(request.user, id);
    await this.rosters.remove({ kind: 'department', id }, month);
    return null;
  }

  @Get('groups/:id/rosters/:month')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'A group’s rota for a month (YYYY-MM) or up to six (YYYY-MM..YYYY-MM)',
    description:
      'For its members, leader and admins who can view group members. Without a saved rota, a suggestion: last month’s roles and this month’s Sundays.',
  })
  @ApiErrors(400, 401, 404)
  async getGroup(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    await this.groupWalls.eventAccess(request.user, id);
    return this.rosters.get({ kind: 'group', id }, month);
  }

  @Put('groups/:id/rosters/:month')
  @Audit('roster_save')
  @ApiOperation({
    summary: 'Save a group’s rota for a month or a span of months',
    description:
      'For workers in the group, its leader and admins who manage group members. With notify, everyone on it is told their duties.',
  })
  @ApiErrors(400, 401, 403, 404)
  async saveGroup(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
    @Body() dto: SaveRosterDto,
  ) {
    await this.groups.requireRosterManager(id, request.user);
    return this.rosters.save(
      { kind: 'group', id },
      month,
      dto,
      request.user.id,
    );
  }

  @Delete('groups/:id/rosters/:month')
  @HttpCode(200)
  @Audit('roster_delete')
  @ApiOperation({
    summary: 'Delete a group’s rota for a month or a span of months',
  })
  @ApiErrors(400, 401, 403, 404)
  async removeGroup(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    await this.groups.requireRosterManager(id, request.user, false);
    await this.rosters.remove({ kind: 'group', id }, month);
    return null;
  }

  @Get('fellowships/:id/rosters/:month')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'A house fellowship’s hosting rota for a month (YYYY-MM) or up to six (YYYY-MM..YYYY-MM)',
    description:
      'For its members, leader and admins who manage fellowships. Without a saved rota, a suggestion: last month’s roles (or Host) and this month’s meeting days.',
  })
  @ApiErrors(400, 401, 403, 404)
  async getFellowship(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    await this.fellowships.requireRotaViewer(
      id,
      request.user.id,
      isAdminWith(request.user, FELLOWSHIP_MANAGE),
    );
    return this.rosters.get({ kind: 'fellowship', id }, month);
  }

  @Put('fellowships/:id/rosters/:month')
  @Audit('roster_save')
  @ApiOperation({
    summary:
      'Save a house fellowship’s hosting rota for a month or a span of months',
    description:
      'For its leader, members the leader has handed the rota to, and admins who manage fellowships. With notify, everyone on it is told their turns. Hosts are reminded the day before.',
  })
  @ApiErrors(400, 401, 403, 404)
  async saveFellowship(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
    @Body() dto: SaveRosterDto,
  ) {
    await this.fellowships.requireLeader(
      id,
      request.user.id,
      isAdminWith(request.user, FELLOWSHIP_MANAGE),
      TeamPermission.ROTA,
    );
    return this.rosters.save(
      { kind: 'fellowship', id },
      month,
      dto,
      request.user.id,
    );
  }

  @Delete('fellowships/:id/rosters/:month')
  @HttpCode(200)
  @Audit('roster_delete')
  @ApiOperation({
    summary: 'Delete a house fellowship’s rota for a month or a span of months',
  })
  @ApiErrors(400, 401, 403, 404)
  async removeFellowship(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('month') month: string,
  ) {
    await this.fellowships.requireLeader(
      id,
      request.user.id,
      isAdminWith(request.user, FELLOWSHIP_MANAGE),
      TeamPermission.ROTA,
    );
    await this.rosters.remove({ kind: 'fellowship', id }, month);
    return null;
  }
}
