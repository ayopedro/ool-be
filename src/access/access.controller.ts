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
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  array,
  accountLookup,
  idResult,
  memberPage,
  profile,
  scope,
  userAccess,
} from '../common/swagger-models';
import type { RequestWithUser } from '../auth/authenticated-request';
import {
  AccountLookupQueryDto,
  AssignRoleDto,
  PermissionProfileDto,
} from './access.dto';
import { AccessService } from './access.service';

@ApiTags('Access')
@Controller('access')
export class AccessController {
  constructor(@Inject(AccessService) private readonly access: AccessService) {}

  private admin(request: RequestWithUser) {
    if (request.user.role.name !== 'admin') throw new ForbiddenException();
    return request.user.id;
  }

  @Get('profiles')
  @ApiEnvelope(200, array(profile))
  @ApiOperation({
    summary: 'List permission profiles',
    description: 'Requires the admin role.',
  })
  @Scopes('access:read')
  profiles(@Req() request: RequestWithUser) {
    this.admin(request);
    return this.access.profiles();
  }

  @Get('scopes')
  @ApiEnvelope(200, array(scope))
  @ApiOperation({
    summary: 'List available scopes',
    description: 'Requires the admin role.',
  })
  @Scopes('access:read')
  scopes(@Req() request: RequestWithUser) {
    this.admin(request);
    return this.access.scopes();
  }

  @Get('users')
  @ApiEnvelope(200, memberPage(accountLookup))
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'Find user accounts for access management',
    description: 'Requires the admin role and access:manage scope.',
  })
  @Scopes('access:manage')
  users(
    @Req() request: RequestWithUser,
    @Query() query: AccountLookupQueryDto,
  ) {
    this.admin(request);
    return this.access.users(query);
  }

  @Get('users/:id')
  @ApiEnvelope(200, userAccess)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Get a user access assignment',
    description: 'Requires the admin role.',
  })
  @Scopes('access:read')
  user(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.admin(request);
    return this.access.user(id);
  }

  @Post('profiles')
  @Audit('access_profile_create')
  @ApiEnvelope(201, profile)
  @ApiErrors(400, 409)
  @ApiOperation({
    summary: 'Create a permission profile',
    description: 'Requires the admin role.',
  })
  @Scopes('access:manage')
  create(@Req() request: RequestWithUser, @Body() dto: PermissionProfileDto) {
    return this.access.create(this.admin(request), dto);
  }

  @Patch('profiles/:id')
  @Audit('access_profile_update')
  @ApiEnvelope(200, profile)
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Update a permission profile',
    description: 'Requires the admin role.',
  })
  @Scopes('access:manage')
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PermissionProfileDto,
  ) {
    return this.access.update(this.admin(request), id, dto);
  }

  @Delete('profiles/:id')
  @Audit('access_profile_delete')
  @ApiEnvelope(200, idResult)
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Delete a permission profile',
    description: 'Requires the admin role.',
  })
  @Scopes('access:manage')
  remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.access.remove(this.admin(request), id);
  }

  @Patch('users/:id/role')
  @Audit('access_role_assign')
  @ApiEnvelope(200, userAccess)
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Assign a user role',
    description: 'Requires the admin role.',
  })
  @Scopes('access:manage')
  assign(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignRoleDto,
  ) {
    return this.access.assign(this.admin(request), id, dto);
  }
}
