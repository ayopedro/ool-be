import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import { Scopes } from '../common/decorators/scopes.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import {
  AdminMemberQueryDto,
  MemberQueryDto,
  UpdateMemberDto,
  UpdateOwnMemberDto,
  UpdateSuspensionDto,
} from './member.dto';
import { MemberService } from './member.service';

function requireAdmin(request: RequestWithUser) {
  if (request.user.role.name !== 'admin') throw new ForbiddenException();
}

@Controller('members')
export class MemberController {
  constructor(private readonly members: MemberService) {}

  @Get()
  list(@Req() request: RequestWithUser, @Query() query: MemberQueryDto) {
    if (!['member', 'admin'].includes(request.user.role.name))
      throw new ForbiddenException();
    return this.members.list(query, false);
  }

  @Get('me')
  own(@Req() request: RequestWithUser) {
    return this.members.own(request.user.id);
  }

  @Patch('me')
  updateOwn(@Req() request: RequestWithUser, @Body() dto: UpdateOwnMemberDto) {
    return this.members.updateOwn(request.user.id, dto);
  }

  @Get('admin')
  @Scopes('member:read', 'member:manage')
  adminList(
    @Req() request: RequestWithUser,
    @Query() query: AdminMemberQueryDto,
  ) {
    requireAdmin(request);
    return this.members.list(query, true, query.status);
  }

  @Get('admin/overview')
  @Scopes('member:read', 'member:manage')
  overview(@Req() request: RequestWithUser) {
    requireAdmin(request);
    return this.members.overview();
  }

  @Patch('admin/:id')
  @Scopes('member:edit', 'member:manage')
  update(
    @Req() request: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateMemberDto,
  ) {
    requireAdmin(request);
    return this.members.update(id, dto);
  }

  @Patch('admin/:id/suspension')
  @Scopes('member:edit', 'member:manage')
  suspension(
    @Req() request: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateSuspensionDto,
  ) {
    requireAdmin(request);
    return this.members.setSuspension(id, dto.isSuspended);
  }
}
