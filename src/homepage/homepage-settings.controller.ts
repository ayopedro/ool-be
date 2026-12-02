import { Body, Controller, Get, Header, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { frontendUrl } from '../common/frontend-url';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { HomepageSettingsDto } from './homepage-settings.dto';
import { HomepageSettingsService } from './homepage-settings.service';
import { ShareImageService } from './share-image.service';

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
    private readonly settings: HomepageSettingsService,
    private readonly shareImage: ShareImageService,
  ) {}

  @Get()
  @IsPublic()
  @ApiOperation({ summary: 'Read the homepage hero photo' })
  @ApiEnvelope(200, settingsSchema)
  read() {
    return this.settings.read();
  }

  @Get('share-image.jpg')
  @IsPublic()
  @ApiOperation({
    summary: 'The hero photo as a link preview image (1200×630 JPEG)',
    description:
      'Used as og:image. Without a hero photo of our own, redirects to the website’s default share image.',
  })
  async shareImageFile(@Res() response: Response) {
    const image = await this.shareImage.image();
    if (image) {
      response
        .set({
          'Content-Type': 'image/jpeg',
          // Short, so a new hero reaches previews soon; apps keep their own copy anyway.
          'Cache-Control': 'public, max-age=3600',
          'Cross-Origin-Resource-Policy': 'cross-origin',
        })
        .send(image);
      return;
    }
    const site = frontendUrl();
    if (site.startsWith('http')) response.redirect(302, `${site}/og-image.jpg`);
    else response.status(404).end();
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
