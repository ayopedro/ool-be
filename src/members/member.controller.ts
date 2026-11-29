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
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  adminMember,
  celebration,
  member,
  memberOverview,
  memberPage,
  ownMember,
} from '../common/swagger-models';
import type { RequestWithUser } from '../auth/authenticated-request';
import {
  AdminMemberQueryDto,
  CelebrationQueryDto,
  MemberQueryDto,
  UpdateMemberDto,
  UpdateOwnMemberDto,
  UpdateSuspensionDto,
} from './member.dto';
import { MemberService } from './member.service';

function requireAdmin(request: RequestWithUser) {
  if (request.user.role.name !== 'admin') throw new ForbiddenException();
}

@ApiTags('Members')
@Controller('members')
export class MemberController {
  constructor(private readonly members: MemberService) {}

  @Get()
  @ApiEnvelope(200, memberPage(member))
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'List active members',
    description: 'Requires the member or admin role.',
  })
  list(@Req() request: RequestWithUser, @Query() query: MemberQueryDto) {
    if (!['member', 'admin'].includes(request.user.role.name))
      throw new ForbiddenException();
    return this.members.list(query, false);
  }

  @Get('celebrations')
  @ApiEnvelope(200, { type: 'array', items: celebration })
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'List upcoming birthdays and wedding anniversaries',
    description:
      'Only members who opted in are included, and only the day and month are shown. Requires the member or admin role.',
  })
  celebrations(
    @Req() request: RequestWithUser,
    @Query() query: CelebrationQueryDto,
  ) {
    if (!['member', 'admin'].includes(request.user.role.name))
      throw new ForbiddenException();
    return this.members.celebrations(query);
  }

  @Get('me')
  @ApiEnvelope(200, ownMember)
  @ApiErrors(404)
  @ApiOperation({ summary: 'Get the current member profile' })
  own(@Req() request: RequestWithUser) {
    return this.members.own(request.user.id);
  }

  @Patch('me')
  @Audit('member_profile_update')
  @ApiEnvelope(200, ownMember)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: 'Update the current member profile' })
  updateOwn(@Req() request: RequestWithUser, @Body() dto: UpdateOwnMemberDto) {
    return this.members.updateOwn(request.user.id, dto);
  }

  @Get('admin')
  @ApiEnvelope(200, memberPage(adminMember))
  @ApiErrors(400)
  @ApiOperation({
    summary: 'List members for administration',
    description: 'Requires the admin role.',
  })
  @Scopes('member:read', 'member:manage')
  adminList(
    @Req() request: RequestWithUser,
    @Query() query: AdminMemberQueryDto,
  ) {
    requireAdmin(request);
    return this.members.list(query, true, query.status);
  }

  @Get('admin/overview')
  @ApiEnvelope(200, memberOverview)
  @ApiOperation({
    summary: 'Get member statistics',
    description: 'Requires the admin role.',
  })
  @Scopes('member:read', 'member:manage')
  overview(@Req() request: RequestWithUser) {
    requireAdmin(request);
    return this.members.overview();
  }

  @Patch('admin/:id')
  @Audit('member_admin_update')
  @ApiEnvelope(200, adminMember)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Update a member profile',
    description: 'Requires the admin role.',
  })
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
  @Audit('member_suspension_update')
  @ApiEnvelope(200, adminMember)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Change member suspension',
    description: 'Requires the admin role.',
  })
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
