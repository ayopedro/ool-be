import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminGuard } from '../auth/admin.guard';
import { Scopes } from '../common/decorators/scopes.decorator';
import { object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { AuthEmailSettingsDto } from './auth-email-settings.dto';
import { AuthEmailSettingsService } from './auth-email-settings.service';

const settingsSchema = object({
  source: {
    type: 'string',
    enum: ['saved', 'environment', 'none', 'reconfiguration_required'],
  },
  from: { type: 'string', nullable: true },
  provider: { type: 'string', enum: ['resend', 'smtp'] },
  apiKeyConfigured: { type: 'boolean' },
  host: { type: 'string', nullable: true },
  port: { type: 'integer', nullable: true },
  secure: { type: 'boolean', nullable: true },
  usernameConfigured: { type: 'boolean' },
  passwordConfigured: { type: 'boolean' },
});

@ApiTags('Email settings')
@ApiBearerAuth('access-token')
@ApiErrors(400, 401, 403, 503)
@Controller('settings/auth-email')
@Scopes('email-settings:manage')
@UseGuards(AdminGuard)
export class AuthEmailSettingsController {
  constructor(
    @Inject(AuthEmailSettingsService)
    private readonly settings: AuthEmailSettingsService,
  ) {}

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
