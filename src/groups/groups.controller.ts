import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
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
  constructor(@Inject(GroupsService) private readonly groups: GroupsService) {}

  @Get()
  @ApiEnvelope(200, array(group))
  @ApiOperation({ summary: 'List groups' })
  @IsPublic()
  list() {
    return this.groups.list();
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
  @IsPublic()
  get(@Param('id') id: string) {
    return this.groups.get(id);
  }

  @Post()
  @ApiEnvelope(201, group)
  @ApiErrors(400)
  @ApiOperation({ summary: 'Create a group' })
  @Scopes('groups:write')
  create(@Body() body: CreateGroupDto) {
    return this.groups.create(body);
  }

  @Patch(':id')
  @ApiEnvelope(200, group)
  @ApiErrors(400, 404, 409)
  @ApiOperation({ summary: 'Update a group' })
  @Scopes('groups:write')
  update(@Param('id') id: string, @Body() body: UpdateGroupDto) {
    return this.groups.update(id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Archive a group' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  @Scopes('groups:write')
  archive(@Param('id') id: string) {
    return this.groups.archive(id);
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
  @ApiOperation({ summary: 'Join or request to join a group' })
  @ApiEnvelope(201, {
    type: 'object',
    required: ['status'],
    properties: { status: { type: 'string', enum: ['member', 'pending'] } },
  })
  @ApiErrors(403, 404, 409)
  join(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.join(id, req.user.id);
  }

  @Delete(':id/join')
  @ApiOperation({ summary: 'Leave a group or cancel a join request' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(403, 404)
  leave(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.leave(id, req.user.id);
  }

  @Put(':id/members/:memberId')
  @ApiOperation({ summary: 'Add a group member' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404, 409)
  @Scopes('groups:members:write')
  addMember(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.addMember(id, memberId);
  }

  @Delete(':id/members/:memberId')
  @ApiOperation({ summary: 'Remove a group member' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  @Scopes('groups:members:write')
  removeMember(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.removeMember(id, memberId);
  }

  @Get(':id/requests')
  @ApiEnvelope(200, array(groupMemberRequest))
  @ApiErrors(404)
  @ApiOperation({ summary: 'List group join requests' })
  @Scopes('groups:members:write')
  requests(@Param('id') id: string) {
    return this.groups.requests(id);
  }

  @Post(':id/requests/:memberId/approve')
  @ApiOperation({ summary: 'Approve a group join request' })
  @ApiEnvelope(201, nullData)
  @ApiErrors(404, 409)
  @Scopes('groups:members:write')
  approve(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.addMember(id, memberId, true);
  }

  @Delete(':id/requests/:memberId')
  @ApiOperation({ summary: 'Reject a group join request' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  @Scopes('groups:members:write')
  reject(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.removeMember(id, memberId, true);
  }
}
