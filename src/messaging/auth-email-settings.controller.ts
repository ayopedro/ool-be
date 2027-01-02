import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { emailSettingsSchema } from './email-settings-schema';
import { AuthEmailSettingsDto } from './auth-email-settings.dto';
import { AuthEmailSettingsService } from './auth-email-settings.service';

const settingsSchema = emailSettingsSchema(['resend', 'smtp', 'ses']);

@ApiTags('Email settings')
@ApiBearerAuth('access-token')
@ApiErrors(400, 401, 403, 503)
@Controller('settings/auth-email')
@AdminScopes('email-settings:manage')
export class AuthEmailSettingsController {
  constructor(private readonly settings: AuthEmailSettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read authentication email settings' })
  @ApiEnvelope(200, settingsSchema)
  read() {
    return this.settings.read();
  }

  @Put()
  @Audit('auth_email_settings_update')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Save authentication email settings' })
  @ApiEnvelope(200, settingsSchema)
  save(@Body() dto: AuthEmailSettingsDto) {
    return this.settings.save(dto);
  }
}
