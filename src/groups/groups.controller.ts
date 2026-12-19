import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type {
  AuthenticatedRequest,
  RequestWithUser,
} from '../auth/authenticated-request';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  array,
  group,
  groupMember,
  groupMemberRequest,
  groupRequest,
} from '../common/swagger-models';
import { CreateGroupDto, UpdateGroupDto } from './groups.dto';
import { GroupsService } from './groups.service';

@ApiTags('Groups')
@Controller('groups')
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  @Get()
  @ApiEnvelope(200, array(group))
  @ApiOperation({ summary: 'List groups' })
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  list(@Req() req: AuthenticatedRequest) {
    return this.groups.list(req.user);
  }

  @Get('mine')
  @ApiEnvelope(200, array(group))
  @ApiOperation({ summary: 'List my groups' })
  mine(@Req() req: RequestWithUser) {
    return this.groups.mine(req.user.id);
  }

  @Get('my-requests')
  @ApiEnvelope(200, array(groupRequest))
  @ApiOperation({ summary: 'List my group join requests' })
  mineRequests(@Req() req: RequestWithUser) {
    return this.groups.mineRequests(req.user.id);
  }

  @Get(':id')
  @ApiEnvelope(200, group)
  @ApiErrors(404)
  @ApiOperation({ summary: 'Get a group' })
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  get(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.groups.get(id, req.user);
  }

  @Post()
  @Audit('group_create')
  @ApiEnvelope(201, group)
  @ApiErrors(400)
  @ApiOperation({ summary: 'Create a group' })
  @AdminScopes('groups:write')
  create(@Body() body: CreateGroupDto) {
    return this.groups.create(body);
  }

  @Patch(':id')
  @Audit('group_update')
  @ApiEnvelope(200, group)
  @ApiErrors(400, 404, 409)
  @ApiOperation({ summary: 'Update a group' })
  @AdminScopes('groups:write')
  update(@Param('id') id: string, @Body() body: UpdateGroupDto) {
    return this.groups.update(id, body);
  }

  @Delete(':id')
  @Audit('group_archive')
  @ApiOperation({ summary: 'Archive a group' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  @AdminScopes('groups:write')
  archive(@Param('id') id: string) {
    return this.groups.archive(id);
  }

  @Delete(':id/permanent')
  @Audit('group_delete')
  @ApiOperation({ summary: 'Permanently delete a group' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  @AdminScopes('groups:delete')
  async remove(@Req() req: RequestWithUser, @Param('id') id: string) {
    const group = await this.groups.remove(id);
    req.auditTarget = group.name;
    req.auditPrivateGroup = group.isPrivate;
    return null;
  }

  @Get(':id/members')
  @ApiEnvelope(200, array(groupMember))
  @ApiErrors(403, 404)
  @ApiOperation({
    summary: 'List group members',
    description: 'Requires group membership or the groups:members:read scope.',
  })
  members(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.members(id, req.user);
  }

  @Post(':id/join')
  @Audit('group_join')
  @ApiOperation({ summary: 'Join or request to join a group' })
  @ApiEnvelope(201, {
    type: 'object',
    required: ['status'],
    properties: { status: { type: 'string', enum: ['member', 'pending'] } },
  })
  @ApiErrors(403, 404, 409)
  join(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.join(id, req.user);
  }

  @Delete(':id/join')
  @Audit('group_leave')
  @ApiOperation({ summary: 'Leave a group or cancel a join request' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(403, 404)
  leave(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.leave(id, req.user.id);
  }

  @Put(':id/members/:memberId')
  @Audit('group_member_add')
  @ApiOperation({ summary: 'Add a group member' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404, 409)
  async addMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Req() req: RequestWithUser,
  ) {
    await this.groups.requireManager(id, req.user);
    return this.groups.addMember(id, memberId);
  }

  @Delete(':id/members/:memberId')
  @Audit('group_member_remove')
  @ApiOperation({ summary: 'Remove a group member' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  @AdminScopes('groups:members:write')
  removeMember(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.removeMember(id, memberId);
  }

  @Get(':id/requests')
  @ApiEnvelope(200, array(groupMemberRequest))
  @ApiErrors(404)
  @ApiOperation({
    summary: 'List group join requests',
    description:
      'For admins who manage group members, the group’s leader, and members the leader has handed join requests to.',
  })
  async requests(@Param('id') id: string, @Req() req: RequestWithUser) {
    await this.groups.requireRequestReviewer(id, req.user);
    return this.groups.requests(id);
  }

  @Post(':id/requests/:memberId/approve')
  @Audit('group_request_approve')
  @ApiOperation({ summary: 'Approve a group join request' })
  @ApiEnvelope(201, nullData)
  @ApiErrors(404, 409)
  async approve(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Req() req: RequestWithUser,
  ) {
    await this.groups.requireRequestReviewer(id, req.user);
    return this.groups.addMember(id, memberId, true);
  }

  @Delete(':id/requests/:memberId')
  @Audit('group_request_reject')
  @ApiOperation({ summary: 'Reject a group join request' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  async reject(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Req() req: RequestWithUser,
  ) {
    await this.groups.requireRequestReviewer(id, req.user);
    return this.groups.removeMember(id, memberId, true);
  }
}
