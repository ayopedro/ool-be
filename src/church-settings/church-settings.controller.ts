import { Body, Controller, Get, Header, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { churchProfileSchema } from './church-profile.schema';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ChurchProfileDto } from './church-profile.dto';
import { ChurchProfileService } from './church-profile.service';
import { ChurchSettingsDto } from './church-settings.dto';
import { ChurchSettingsService } from './church-settings.service';

@ApiTags('Church settings')
@Controller('settings/church')
export class ChurchSettingsController {
  constructor(
    private readonly settings: ChurchSettingsService,
    private readonly profile: ChurchProfileService,
  ) {}

  @Get('profile')
  @OptionalAuth()
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({
    summary: 'Read the church profile',
    description:
      'Name, address, contact details and regular service times, for the website, the app and emails.',
  })
  @ApiEnvelope(200, churchProfileSchema)
  readProfile() {
    return this.profile.get();
  }

  @Put('profile')
  @Audit('church_profile_update')
  @AdminScopes('settings:manage')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update the church profile' })
  @ApiEnvelope(200, churchProfileSchema)
  @ApiErrors(400, 401, 403)
  saveProfile(@Body() dto: ChurchProfileDto) {
    return this.profile.save(dto);
  }

  @Get()
  @OptionalAuth()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Read public church settings',
    description:
      'The prayer line number, giving accounts and the site banner (when one is showing for this visitor).',
  })
  read(@Req() request: Partial<RequestWithUser>) {
    return this.settings.public(Boolean(request.user));
  }

  @Get('admin')
  @AdminScopes('settings:manage')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Read every church setting' })
  @ApiErrors(401, 403)
  admin() {
    return this.settings.admin();
  }

  @Put('admin')
  @Audit('church_settings_update')
  @AdminScopes('settings:manage')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update church settings' })
  @ApiErrors(400, 401, 403)
  save(@Body() dto: ChurchSettingsDto) {
    return this.settings.save(dto);
  }
}
