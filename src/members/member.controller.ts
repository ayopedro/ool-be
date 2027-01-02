import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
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
  DeleteOwnAccountDto,
  MemberQueryDto,
  UpdateMemberDto,
  UpdateMemberDatesDto,
  UpdateOwnMemberDto,
  UpdateSuspensionDto,
} from './member.dto';
import { MemberService } from './member.service';
import { AuthFlowService } from '../auth/auth-flow.service';
import { UploadService } from '../uploads/upload.service';
import { ImageUpload } from '../uploads/image-upload.decorator';

@ApiTags('Members')
@Controller('members')
export class MemberController {
  constructor(
    private readonly members: MemberService,
    private readonly uploads: UploadService,
    private readonly authFlows: AuthFlowService,
  ) {}

  @Get()
  @ApiEnvelope(200, memberPage(member))
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'List active members',
    description: 'Requires the member, worker or admin role.',
  })
  list(@Req() request: RequestWithUser, @Query() query: MemberQueryDto) {
    if (
      !request.user.roles.some((role) =>
        ['member', 'worker', 'admin'].includes(role.name),
      )
    )
      throw new ForbiddenException();
    return this.members.list(query, false);
  }

  @Get('celebrations')
  @ApiEnvelope(200, { type: 'array', items: celebration })
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'List upcoming birthdays and wedding anniversaries',
    description:
      'Only members who opted in are included, and only the day and month are shown. Requires the member, worker or admin role.',
  })
  celebrations(
    @Req() request: RequestWithUser,
    @Query() query: CelebrationQueryDto,
  ) {
    if (
      !request.user.roles.some((role) =>
        ['member', 'worker', 'admin'].includes(role.name),
      )
    )
      throw new ForbiddenException();
    return this.members.celebrations(query, new Date(), request.user.id);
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
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Update the current member profile',
    description:
      'Gender, date of birth and wedding date cannot be changed once set. Contact an admin for corrections.',
  })
  updateOwn(@Req() request: RequestWithUser, @Body() dto: UpdateOwnMemberDto) {
    return this.members.updateOwn(request.user.id, dto);
  }

  @Audit('profile_photo_update')
  @Post('me/photo')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Add or change your profile photo',
    description:
      'One JPEG, PNG or WebP image up to 5 MiB. It is cropped square and resized to 512px. Signed-in members see it.',
  })
  @ApiErrors(400, 404)
  @ImageUpload('photoUrl')
  async setPhoto(
    @Req() request: RequestWithUser,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    const { url } = await this.uploads.photo(file, 'images/photos');
    const previous = await this.members.setPhoto(request.user.id, url);
    await this.uploads.remove(previous);
    return { photoUrl: url };
  }

  @Audit('profile_photo_remove')
  @Delete('me/photo')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove your profile photo' })
  @ApiEnvelope(200, nullData)
  @ApiErrors(404)
  async removePhoto(@Req() request: RequestWithUser) {
    const previous = await this.members.setPhoto(request.user.id, null);
    await this.uploads.remove(previous);
    return null;
  }

  @Audit('onboarding_complete')
  @Post('me/onboarding')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Finish (or skip) the welcome step',
    description:
      'Their date of birth must be on their profile first (PATCH /members/me); otherwise 400. Gender may be left unspecified ("prefer not to say").',
  })
  @ApiEnvelope(200, {
    type: 'object',
    required: ['onboardedAt'],
    properties: { onboardedAt: { type: 'string', format: 'date-time' } },
  })
  @ApiErrors(400, 404)
  finishOnboarding(@Req() request: RequestWithUser) {
    return this.members.finishOnboarding(request.user.id);
  }

  @Delete('me')
  @HttpCode(200)
  @Audit('member_self_delete')
  @ApiEnvelope(200, nullData)
  @ApiErrors(403, 404, 409)
  @ApiOperation({
    summary: 'Delete your own account',
    description:
      'Permanent. Removes your account and personal details; your posts stay as a deactivated account. Admins and fellowship leaders must hand over their role first.',
  })
  async removeOwn(
    @Req() request: RequestWithUser,
    @Body() dto: DeleteOwnAccountDto,
  ) {
    request.auditTarget = await this.members.removeOwn(
      request.user.id,
      dto.password,
    );
    return null;
  }

  @Get('admin')
  @ApiEnvelope(200, memberPage(adminMember))
  @ApiErrors(400)
  @ApiOperation({
    summary: 'List members for administration',
    description: 'Requires the admin role.',
  })
  @AdminScopes('member:read')
  adminList(
    @Req() request: RequestWithUser,
    @Query() query: AdminMemberQueryDto,
  ) {
    return this.members.list(query, true, query.status);
  }

  @Get('admin/overview')
  @ApiEnvelope(200, memberOverview)
  @ApiOperation({
    summary: 'Get member statistics',
    description: 'Requires the admin role.',
  })
  @AdminScopes('member:read')
  overview() {
    return this.members.overview();
  }

  @Get(':id/profile')
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'View a member profile',
    description:
      'What other members can see: contact details, groups, public departments, fellowships, shared celebrations and recent posts. Requires the member, worker or admin role.',
  })
  profile(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (
      !request.user.roles.some((role) =>
        ['member', 'worker', 'admin'].includes(role.name),
      )
    )
      throw new ForbiddenException();
    return this.members.profile(request.user.id, id);
  }

  @Audit('member_dates_view')
  @Get('admin/:id/dates')
  @ApiEnvelope(200, {
    type: 'object',
    required: ['weddingDate'],
    properties: {
      weddingDate: { type: 'string', format: 'date', nullable: true },
    },
  })
  @ApiErrors(404)
  @ApiOperation({ summary: 'Get member dates for correction' })
  @AdminScopes('member:dates:edit')
  adminDates(@Param('id', ParseUUIDPipe) id: string) {
    return this.members.adminDates(id);
  }

  @Patch('admin/:id/dates')
  @Audit('member_admin_update')
  @ApiEnvelope(200, {
    type: 'object',
    required: ['weddingDate'],
    properties: {
      weddingDate: { type: 'string', format: 'date', nullable: true },
    },
  })
  @ApiErrors(400, 403, 404)
  @ApiOperation({ summary: 'Correct a member’s profile dates' })
  @AdminScopes('member:dates:edit')
  updateAdminDates(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMemberDatesDto,
  ) {
    return this.members.updateDates(id, dto);
  }

  @Patch('admin/:id')
  @Audit('member_admin_update')
  @ApiEnvelope(200, adminMember)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Update a member profile',
    description: 'Requires the admin role.',
  })
  @AdminScopes('member:edit')
  update(
    @Req() request: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateMemberDto,
  ) {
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
  @AdminScopes('member:suspend')
  suspension(
    @Req() request: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateSuspensionDto,
  ) {
    return this.members.setSuspension(id, dto.isSuspended);
  }

  @Post('admin/:id/password-reset')
  @HttpCode(202)
  @Audit('member_password_reset')
  @ApiEnvelope(202, nullData)
  @ApiErrors(403, 404, 409, 429)
  @ApiOperation({
    summary: 'Email a member a password reset code',
    description:
      'Sends the same code as "Forgot password"; the member sets the new password themselves. Admins never set or see it. Requires the "Edit member records" scope.',
  })
  @AdminScopes('member:edit')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async sendPasswordReset(@Param('id', ParseUUIDPipe) id: string) {
    await this.authFlows.sendPasswordResetFor(id);
    return null;
  }

  @Delete('admin/:id')
  @HttpCode(200)
  @Audit('member_delete')
  @ApiEnvelope(200, nullData)
  @ApiErrors(403, 404, 409)
  @ApiOperation({
    summary: 'Permanently delete a member',
    description:
      'Removes their account and personal details; their posts stay, shown as a deactivated account. Admins, yourself and fellowship leaders cannot be deleted.',
  })
  @AdminScopes('member:delete')
  async remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    request.auditTarget = await this.members.remove(id, request.user.id);
    return null;
  }
}
