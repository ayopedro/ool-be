import { Body, Controller, Get, Header, Inject, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { HomepageSettingsDto } from './homepage-settings.dto';
import { HomepageSettingsService } from './homepage-settings.service';

const settingsSchema = object({
  heroImageUrl: {
    type: 'string',
    nullable: true,
    description: 'Null means the site shows its default photo.',
  },
  heroImageAlt: { type: 'string', nullable: true },
});

@ApiTags('Homepage settings')
@Controller('settings/homepage')
export class HomepageSettingsController {
  constructor(
    @Inject(HomepageSettingsService)
    private readonly settings: HomepageSettingsService,
  ) {}

  @Get()
  @IsPublic()
  @ApiOperation({ summary: 'Read the homepage hero photo' })
  @ApiEnvelope(200, settingsSchema)
  read() {
    return this.settings.read();
  }

  @Put()
  @Audit('homepage_settings_update')
  @AdminScopes('homepage:manage')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Set or clear the homepage hero photo',
    description:
      'Requires the admin role and homepage:manage. Upload the photo with POST /uploads/images first, then save its URL here.',
  })
  @ApiEnvelope(200, settingsSchema)
  @ApiErrors(400, 401, 403)
  save(@Body() dto: HomepageSettingsDto) {
    return this.settings.save(dto);
  }
}
