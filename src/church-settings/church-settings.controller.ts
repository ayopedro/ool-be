import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiErrors } from '../common/swagger-responses';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ChurchSettingsDto } from './church-settings.dto';
import { ChurchSettingsService } from './church-settings.service';

@ApiTags('Church settings')
@Controller('settings/church')
export class ChurchSettingsController {
  constructor(
    @Inject(ChurchSettingsService)
    private readonly settings: ChurchSettingsService,
  ) {}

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
