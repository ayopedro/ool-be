import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiErrors } from '../common/swagger-responses';
import { AccountInvitesService } from './account-invites.service';
import {
  AcceptInviteDto,
  NewcomerDetailsDto,
  NewcomerNoteDto,
  NewcomerQueryDto,
  PublicNewcomerDto,
  UpdateNewcomerDto,
} from './newcomers.dto';
import { NEWCOMERS_SCOPE, NewcomersService } from './newcomers.service';

@ApiTags('New members')
@Controller('newcomers')
export class NewcomersController {
  constructor(
    @Inject(NewcomersService) private readonly newcomers: NewcomersService,
  ) {}

  @Post()
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(202)
  @ApiOperation({
    summary: 'New members form',
    description:
      'Open to everyone. The follow-up team is told. With createAccount, an account is created and an invitation emailed.',
  })
  @ApiErrors(400, 429)
  submit(
    @Req() request: Partial<RequestWithUser>,
    @Body() dto: PublicNewcomerDto,
  ) {
    return this.newcomers.submit(dto, request.user);
  }

  @Get('admin')
  @AdminScopes(NEWCOMERS_SCOPE)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'New members to follow up' })
  list(@Req() request: RequestWithUser, @Query() query: NewcomerQueryDto) {
    return this.newcomers.list(query, request.user);
  }

  @Get('admin/insights')
  @AdminScopes(NEWCOMERS_SCOPE)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'New member analytics',
    description:
      'Arrivals and joins over the last six months, progress, how people heard about us and their interests.',
  })
  insights() {
    return this.newcomers.insights();
  }

  @Get('admin/team')
  @AdminScopes(NEWCOMERS_SCOPE)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'People who follow up new members' })
  team() {
    return this.newcomers.team();
  }

  @Post('admin')
  @Audit('newcomer_create')
  @AdminScopes(NEWCOMERS_SCOPE)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Add a new member (e.g. from a welcome card)' })
  @ApiErrors(400, 403)
  add(@Req() request: RequestWithUser, @Body() dto: NewcomerDetailsDto) {
    return this.newcomers.add(dto, request.user);
  }

  @Get('admin/:id')
  @AdminScopes(NEWCOMERS_SCOPE)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'A new member with their notes' })
  @ApiErrors(404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.newcomers.get(id);
  }

  @Patch('admin/:id')
  @Audit('newcomer_update')
  @AdminScopes(NEWCOMERS_SCOPE)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Update progress, who is following up, or contact details',
  })
  @ApiErrors(400, 404)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNewcomerDto,
  ) {
    return this.newcomers.update(id, dto);
  }

  @Post('admin/:id/notes')
  @AdminScopes(NEWCOMERS_SCOPE)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Add a follow-up note' })
  @ApiErrors(400, 404)
  addNote(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: NewcomerNoteDto,
  ) {
    return this.newcomers.addNote(id, dto.body, request.user);
  }

  @Post('admin/:id/invite')
  @Audit('newcomer_invite')
  @AdminScopes(NEWCOMERS_SCOPE)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Create their account and email an invitation (or send a fresh link)',
  })
  @ApiErrors(400, 404, 503)
  invite(@Param('id', ParseUUIDPipe) id: string) {
    return this.newcomers.invite(id);
  }
}

@ApiTags('Account invitations')
@Controller('auth/invites')
export class AccountInvitesController {
  constructor(
    @Inject(AccountInvitesService)
    private readonly invites: AccountInvitesService,
  ) {}

  @Get(':token')
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Who an invitation is for' })
  @ApiErrors(410, 429)
  describe(@Param('token') token: string) {
    return this.invites.describe(token);
  }

  @Post(':token/accept')
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @ApiOperation({
    summary: 'Choose a password and open the account',
    description:
      'Also confirms the email address. Sign in afterwards with the same password.',
  })
  @ApiErrors(400, 410, 429)
  accept(@Param('token') token: string, @Body() dto: AcceptInviteDto) {
    return this.invites.accept(token, dto.password);
  }
}
