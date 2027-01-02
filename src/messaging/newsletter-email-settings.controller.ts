import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { emailSettingsSchema } from './email-settings-schema';
import { NewsletterEmailSettingsDto } from './newsletter-email-settings.dto';
import { NewsletterEmailSettingsService } from './newsletter-email-settings.service';

const settingsSchema = emailSettingsSchema(
  ['sendgrid', 'resend', 'smtp', 'ses'],
  {
    blockingCampaignIds: {
      type: 'array',
      items: { type: 'string', format: 'uuid' },
    },
  },
);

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
