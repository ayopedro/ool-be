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
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import { CreateGroupDto, UpdateGroupDto } from './groups.dto';
import { GroupsService } from './groups.service';

@Controller('groups')
export class GroupsController {
  constructor(@Inject(GroupsService) private readonly groups: GroupsService) {}

  @Get()
  @IsPublic()
  list() {
    return this.groups.list();
  }

  @Get('mine')
  mine(@Req() req: RequestWithUser) {
    return this.groups.mine(req.user.id);
  }

  @Get('my-requests')
  mineRequests(@Req() req: RequestWithUser) {
    return this.groups.mineRequests(req.user.id);
  }

  @Get(':id')
  @IsPublic()
  get(@Param('id') id: string) {
    return this.groups.get(id);
  }

  @Post()
  @Scopes('groups:write')
  create(@Body() body: CreateGroupDto) {
    return this.groups.create(body);
  }

  @Patch(':id')
  @Scopes('groups:write')
  update(@Param('id') id: string, @Body() body: UpdateGroupDto) {
    return this.groups.update(id, body);
  }

  @Delete(':id')
  @Scopes('groups:write')
  archive(@Param('id') id: string) {
    return this.groups.archive(id);
  }

  @Get(':id/members')
  members(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.members(id, req.user);
  }

  @Post(':id/join')
  join(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.join(id, req.user.id);
  }

  @Delete(':id/join')
  leave(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.groups.leave(id, req.user.id);
  }

  @Put(':id/members/:memberId')
  @Scopes('groups:members:write')
  addMember(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.addMember(id, memberId);
  }

  @Delete(':id/members/:memberId')
  @Scopes('groups:members:write')
  removeMember(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.removeMember(id, memberId);
  }

  @Get(':id/requests')
  @Scopes('groups:members:write')
  requests(@Param('id') id: string) {
    return this.groups.requests(id);
  }

  @Post(':id/requests/:memberId/approve')
  @Scopes('groups:members:write')
  approve(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.addMember(id, memberId, true);
  }

  @Delete(':id/requests/:memberId')
  @Scopes('groups:members:write')
  reject(@Param('id') id: string, @Param('memberId') memberId: string) {
    return this.groups.removeMember(id, memberId, true);
  }
}
