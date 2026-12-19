import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { TeamPermission } from '../generated/prisma/enums';
import { SetTeamPermissionsDto } from './team-helpers.dto';
import { TeamHelpersService } from './team-helpers.service';
import type { TeamKind } from './team-permissions';

const permissions = array({
  type: 'string',
  enum: Object.values(TeamPermission),
});
const uuid = { type: 'string' as const, format: 'uuid' };
const helpers = object({
  available: permissions,
  members: array(
    object({
      memberId: uuid,
      firstName: { type: 'string' },
      lastName: { type: 'string' },
      permissions,
    }),
  ),
});
const helper = object({ memberId: uuid, permissions });

const LIST = {
  summary: 'Members and what the leader has handed them',
  description:
    'For the leader and admins who manage these teams. The leader is not listed: they can do everything.',
};
const SET = {
  summary: 'Choose what a member can do for the team',
  description:
    'For the leader and admins who manage these teams. EVENTS, ROTA, REQUESTS and WALL; house fellowships have no EVENTS.',
};

/**
 * Leaders handing parts of their job to members: events, the rota, join requests and the wall,
 * for departments, groups and house fellowships.
 */
@ApiTags('Team helpers')
@Controller()
export class TeamHelpersController {
  constructor(private readonly helpers: TeamHelpersService) {}

  @Get('departments/:id/helpers')
  @Header('Cache-Control', 'no-store')
  @ApiOperation(LIST)
  @ApiEnvelope(200, helpers)
  @ApiErrors(401, 403, 404)
  departments(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.helpers.list('department', id, request.user);
  }

  @Put('departments/:id/helpers/:memberId')
  @Audit('team_helper_set')
  @ApiOperation(SET)
  @ApiEnvelope(200, helper)
  @ApiErrors(400, 401, 403, 404)
  setDepartment(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: SetTeamPermissionsDto,
  ) {
    return this.set('department', id, memberId, dto, request);
  }

  @Get('groups/:id/helpers')
  @Header('Cache-Control', 'no-store')
  @ApiOperation(LIST)
  @ApiEnvelope(200, helpers)
  @ApiErrors(401, 403, 404)
  groups(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.helpers.list('group', id, request.user);
  }

  @Put('groups/:id/helpers/:memberId')
  @Audit('team_helper_set')
  @ApiOperation(SET)
  @ApiEnvelope(200, helper)
  @ApiErrors(400, 401, 403, 404)
  setGroup(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: SetTeamPermissionsDto,
  ) {
    return this.set('group', id, memberId, dto, request);
  }

  @Get('fellowships/:id/helpers')
  @Header('Cache-Control', 'no-store')
  @ApiOperation(LIST)
  @ApiEnvelope(200, helpers)
  @ApiErrors(401, 403, 404)
  fellowships(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.helpers.list('fellowship', id, request.user);
  }

  @Put('fellowships/:id/helpers/:memberId')
  @Audit('team_helper_set')
  @ApiOperation(SET)
  @ApiEnvelope(200, helper)
  @ApiErrors(400, 401, 403, 404)
  setFellowship(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: SetTeamPermissionsDto,
  ) {
    return this.set('fellowship', id, memberId, dto, request);
  }

  private set(
    kind: TeamKind,
    id: string,
    memberId: string,
    dto: SetTeamPermissionsDto,
    request: RequestWithUser,
  ) {
    return this.helpers.set(kind, id, memberId, dto.permissions, request.user);
  }
}
