import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  array,
  accountLookup,
  idResult,
  memberPage,
  permissionScope,
  profile,
  userAccess,
} from '../common/swagger-models';
import type { RequestWithUser } from '../auth/authenticated-request';
import {
  AccountType,
  AccountLookupQueryDto,
  AccountTypeMembersQueryDto,
  AssignRoleDto,
  PermissionProfileDto,
} from './access.dto';
import { AccessService } from './access.service';

@ApiTags('Access')
@Controller('access')
export class AccessController {
  constructor(private readonly access: AccessService) {}

  private admin(request: RequestWithUser) {
    return request.user.id;
  }

  @Get('profiles')
  @ApiEnvelope(200, array(profile))
  @ApiOperation({
    summary: 'List permission profiles',
    description: 'Requires the admin role.',
  })
  @AdminScopes('access:read')
  profiles() {
    return this.access.profiles();
  }

  @Get('scopes')
  @ApiEnvelope(200, array(permissionScope))
  @ApiOperation({
    summary: 'List available scopes',
    description: 'Requires the admin role.',
  })
  @AdminScopes('access:read')
  scopes() {
    return this.access.scopes();
  }

  @Get('users')
  @ApiEnvelope(200, memberPage(accountLookup))
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'Find user accounts for access management',
    description: 'Requires the admin role and access:manage scope.',
  })
  @AdminScopes('access:manage')
  users(@Query() query: AccountLookupQueryDto) {
    return this.access.users(query);
  }

  @Get('account-types')
  @ApiEnvelope(200, {
    type: 'object',
    required: ['member', 'worker', 'admin', 'owner'],
    properties: {
      member: { type: 'integer' },
      worker: { type: 'integer' },
      admin: { type: 'integer' },
      owner: { type: 'integer' },
    },
  })
  @ApiOperation({ summary: 'Count accounts by account type' })
  @AdminScopes('access:read')
  accountTypeCounts() {
    return this.access.accountTypeCounts();
  }

  @Get('account-types/:type/users')
  @ApiEnvelope(
    200,
    memberPage({
      type: 'object',
      required: ['id', 'name', 'email', 'permissionProfiles'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        email: { type: 'string' },
        permissionProfiles: { type: 'array', items: { type: 'string' } },
      },
    }),
  )
  @ApiErrors(400)
  @ApiOperation({ summary: 'List accounts of one type' })
  @AdminScopes('access:read')
  accountTypeUsers(
    @Param('type', new ParseEnumPipe(AccountType)) type: AccountType,
    @Query() query: AccountTypeMembersQueryDto,
  ) {
    return this.access.accountTypeUsers(type, query);
  }

  @Get('users/:id')
  @ApiEnvelope(200, userAccess)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Get a user access assignment',
    description: 'Requires the admin role.',
  })
  @AdminScopes('access:read')
  user(@Param('id', ParseUUIDPipe) id: string) {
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
  @AdminScopes('access:manage')
  create(@Req() request: RequestWithUser, @Body() dto: PermissionProfileDto) {
    return this.access.create(request.user.id, dto);
  }

  @Patch('profiles/:id')
  @Audit('access_profile_update')
  @ApiEnvelope(200, profile)
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Update a permission profile',
    description: 'Requires the admin role.',
  })
  @AdminScopes('access:manage')
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PermissionProfileDto,
  ) {
    return this.access.update(request.user.id, id, dto);
  }

  @Delete('profiles/:id')
  @Audit('access_profile_delete')
  @ApiEnvelope(200, idResult)
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Delete a permission profile',
    description: 'Requires the admin role.',
  })
  @AdminScopes('access:delete')
  async remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const removed = await this.access.remove(request.user.id, id);
    request.auditTarget = removed.name;
    return { id: removed.id };
  }

  @Patch('users/:id/role')
  @Audit('access_role_assign')
  @ApiEnvelope(200, userAccess)
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Assign a user role',
    description: 'Requires the admin role.',
  })
  @AdminScopes('access:manage')
  assign(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignRoleDto,
  ) {
    return this.access.assign(request.user.id, id, dto);
  }
}
