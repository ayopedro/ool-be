import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { ApiErrors } from '../common/swagger-responses';
import {
  EmailUnsubscribeDto,
  MemberEmailPreferencesDto,
  MemberEmailSettingsDto,
} from './member-emails.dto';
import { MemberEmailsService } from './member-emails.service';

@ApiTags('Member emails')
@Controller('email')
export class MemberEmailsController {
  constructor(private readonly emails: MemberEmailsService) {}

  @Get('preferences')
  @ApiBearerAuth('access-token')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Your email choices: weekly summary and event reminders',
  })
  @ApiErrors(401, 404)
  preferences(@Req() request: RequestWithUser) {
    return this.emails.preferences(request.user.id);
  }

  @Audit('member_email_preferences_update')
  @Put('preferences')
  @ApiBearerAuth('access-token')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Turn the weekly summary or event reminder emails on or off',
  })
  @ApiErrors(400, 401, 404)
  savePreferences(
    @Req() request: RequestWithUser,
    @Body() dto: MemberEmailPreferencesDto,
  ) {
    return this.emails.savePreferences(request.user.id, dto);
  }

  @Post('unsubscribe')
  @HttpCode(200)
  @IsPublic()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Turn one kind of email off from the link in it' })
  @ApiErrors(400)
  unsubscribe(@Body() dto: EmailUnsubscribeDto) {
    return this.emails.unsubscribe(dto.token);
  }
}

@ApiTags('Member emails')
@Controller('settings/member-emails')
@AdminScopes('email-settings:manage')
@ApiBearerAuth('access-token')
export class MemberEmailSettingsController {
  constructor(private readonly emails: MemberEmailsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'When the weekly summary goes, and whether member emails are on',
  })
  @ApiErrors(401, 403)
  settings() {
    return this.emails.settings();
  }

  @Put()
  @Audit('member_email_settings_update')
  @ApiOperation({
    summary: 'Change when the weekly summary goes, or pause member emails',
  })
  @ApiErrors(400, 401, 403)
  save(@Body() dto: MemberEmailSettingsDto) {
    return this.emails.saveSettings(dto);
  }

  @Post('test')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Email yourself this week’s summary, to see what members get',
  })
  @ApiErrors(401, 403, 404, 503)
  test(@Req() request: RequestWithUser) {
    return this.emails.sendTestSummary(request.user.id);
  }
}
