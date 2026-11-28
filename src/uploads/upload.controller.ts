import {
  Controller,
  Inject,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard';
import { Scopes } from '../common/decorators/scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { MAX_IMAGE_BYTES, UploadService } from './upload.service';

@ApiTags('Uploads')
@ApiBearerAuth('access-token')
@ApiErrors(400, 401, 403, 413, 500, 503)
@Controller('uploads')
export class UploadController {
  constructor(@Inject(UploadService) private readonly uploads: UploadService) {}

  @Post('images')
  @ApiOperation({
    summary: 'Upload an image',
    description:
      'Requires the admin role and either events:write or announcements:write. Accepts one JPEG, PNG, or WebP image up to 5 MiB.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiEnvelope(201, {
    type: 'object',
    required: ['url'],
    properties: { url: { type: 'string' } },
  })
  @Scopes('events:write', 'announcements:write')
  @UseGuards(AdminGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  )
  image(@UploadedFile() file: { buffer: Buffer } | undefined) {
    return this.uploads.image(file);
  }
}
