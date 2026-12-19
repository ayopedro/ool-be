import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { CelebrationQueryDto } from '../members/member.dto';
import { ChildInviteService } from './child-invite.service';
import {
  AddGuardianDto,
  CreateChildDto,
  InviteChildDto,
  UpdateChildDto,
} from './children.dto';
import { ChildrenService } from './children.service';
import {
  childList,
  childSchema,
  invitedChild,
  parentList,
  removedChild,
  sharedChildBirthdays,
} from './children.swagger';

/** A parent's own children. Only the child's guardians can reach them here. */
@ApiTags('Children')
@Controller('children')
export class ChildrenController {
  constructor(
    private readonly children: ChildrenService,
    private readonly invites: ChildInviteService,
  ) {}

  @Get()
  @ApiEnvelope(200, childList)
  @ApiErrors(404)
  @ApiOperation({
    summary: 'List the children on your profile',
    description: 'Oldest first, each with their next birthday.',
  })
  list(@Req() request: RequestWithUser) {
    return this.children.list(request.user.id);
  }

  @Get('parents')
  @ApiEnvelope(200, parentList)
  @ApiErrors(404)
  @ApiOperation({
    summary: 'List your parents',
    description:
      'When a parent added you as a child and then gave you your own account. Empty for everyone else.',
  })
  parents(@Req() request: RequestWithUser) {
    return this.children.parents(request.user.id);
  }

  @Get('celebrations')
  @ApiEnvelope(200, sharedChildBirthdays)
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: "List children's upcoming birthdays their parents shared",
    description:
      'Only children whose guardians chose to share their birthday, with the day and month only. Requires the member, worker or admin role.',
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
    return this.children.celebrations(request.user.id, query);
  }

  @Post()
  @Audit('child_create')
  @ApiEnvelope(201, childSchema)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Add a child to your profile',
    description:
      'For children under 18. Only you, other guardians you add and admins can see them, unless you share their birthday with the church.',
  })
  create(@Req() request: RequestWithUser, @Body() dto: CreateChildDto) {
    return this.children.create(request.user.id, dto);
  }

  @Patch(':id')
  @Audit('child_update')
  @ApiEnvelope(200, childSchema)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: "Change a child's details, or whether their birthday is shared",
  })
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChildDto,
  ) {
    return this.children.update(request.user.id, id, dto);
  }

  @Delete(':id')
  @Audit('child_remove')
  @ApiEnvelope(200, removedChild)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Take a child off your profile',
    description:
      'Other guardians keep them. When no one else looks after them, their record is deleted.',
  })
  remove(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.children.remove(request.user.id, id);
  }

  @Post(':id/guardians')
  @Audit('child_guardian_add')
  @ApiEnvelope(201, childSchema)
  @ApiErrors(400, 404, 409)
  @ApiOperation({
    summary: 'Add another guardian, such as the other parent',
    description: 'They can then see, change and remove the child too.',
  })
  addGuardian(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddGuardianDto,
  ) {
    return this.children.addGuardian(request.user.id, id, dto);
  }

  @Post(':id/invite')
  @Audit('child_invite')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiEnvelope(201, invitedChild)
  @ApiErrors(400, 404, 409, 503)
  @ApiOperation({
    summary: 'Give a child aged 15 or over their own account',
    description:
      'Emails them an invitation and puts their date of birth on their new profile. They stay on every guardian’s profile, linked to their account.',
  })
  invite(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InviteChildDto,
  ) {
    return this.invites.invite(request.user.id, id, dto);
  }
}
