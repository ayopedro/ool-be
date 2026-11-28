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
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Scopes } from '../common/decorators/scopes.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { AssignRoleDto, PermissionProfileDto } from './access.dto';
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
  @ApiOperation({
    summary: 'List available scopes',
    description: 'Requires the admin role.',
  })
  @Scopes('access:read')
  scopes(@Req() request: RequestWithUser) {
    this.admin(request);
    return this.access.scopes();
  }

  @Get('users/:id')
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
  @ApiOperation({
    summary: 'Create a permission profile',
    description: 'Requires the admin role.',
  })
  @Scopes('access:manage')
  create(@Req() request: RequestWithUser, @Body() dto: PermissionProfileDto) {
    return this.access.create(this.admin(request), dto);
  }

  @Patch('profiles/:id')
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
