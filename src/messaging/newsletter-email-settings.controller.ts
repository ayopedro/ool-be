import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { NewsletterEmailSettingsDto } from './newsletter-email-settings.dto';
import { NewsletterEmailSettingsService } from './newsletter-email-settings.service';

const settingsSchema = object({
  source: {
    type: 'string',
    enum: ['saved', 'environment', 'none', 'reconfiguration_required'],
  },
  provider: { type: 'string', enum: ['sendgrid', 'resend', 'smtp', 'ses'] },
  from: { type: 'string', nullable: true },
  apiKeyConfigured: { type: 'boolean' },
  host: { type: 'string', nullable: true },
  port: { type: 'integer', nullable: true },
  secure: { type: 'boolean', nullable: true },
  usernameConfigured: { type: 'boolean' },
  passwordConfigured: { type: 'boolean' },
  region: { type: 'string', nullable: true },
  accessKeyIdConfigured: { type: 'boolean' },
  secretAccessKeyConfigured: { type: 'boolean' },
  blockingCampaignIds: {
    type: 'array',
    items: { type: 'string', format: 'uuid' },
  },
});

@ApiTags('Email settings')
@ApiBearerAuth('access-token')
@ApiErrors(400, 401, 403, 409, 503)
@Controller('settings/newsletter-email')
@AdminScopes('email-settings:manage')
export class NewsletterEmailSettingsController {
  constructor(private readonly settings: NewsletterEmailSettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read newsletter email settings' })
  @ApiEnvelope(200, settingsSchema)
  read() {
    return this.settings.read();
  }

  @Put()
  @Audit('newsletter_email_settings_update')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Save newsletter email settings' })
  @ApiEnvelope(200, settingsSchema)
  save(@Body() dto: NewsletterEmailSettingsDto) {
    return this.settings.save(dto);
  }
}
