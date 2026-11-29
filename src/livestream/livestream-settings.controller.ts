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
import { IsPublic } from '../common/decorators/is-public.decorator';
import { Scopes } from '../common/decorators/scopes.decorator';
import { object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { LivestreamSettingsDto } from './livestream-settings.dto';
import { LivestreamSettingsService } from './livestream-settings.service';

const settingsSchema = object({
  url: { type: 'string', maxLength: 2048 },
  enabled: { type: 'boolean' },
});

@ApiTags('Livestream settings')
@Controller('settings/livestream')
export class LivestreamSettingsController {
  constructor(
    @Inject(LivestreamSettingsService)
    private readonly settings: LivestreamSettingsService,
  ) {}

  @Get()
  @IsPublic()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read public livestream settings' })
  @ApiEnvelope(200, settingsSchema)
  read() {
    return this.settings.read();
  }

  @Put()
  @Audit('livestream_settings_update')
  @UseGuards(AdminGuard)
  @Scopes('livestream:manage')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Update livestream settings',
    description: 'Requires the admin role and livestream:manage scope.',
  })
  @ApiEnvelope(200, settingsSchema)
  @ApiErrors(400, 401, 403)
  save(@Body() dto: LivestreamSettingsDto) {
    return this.settings.save(dto);
  }
}
