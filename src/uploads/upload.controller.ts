import {
  Controller,
  Post,
  Query,
  UploadedFile,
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
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { STORAGE_FOLDERS } from '../storage/object-storage';
import { ImageUploadQueryDto } from './upload.dto';
import { MAX_IMAGE_BYTES, UploadService } from './upload.service';

@ApiTags('Uploads')
@ApiBearerAuth('access-token')
@ApiErrors(400, 401, 403, 413, 500, 503)
@Controller('uploads')
export class UploadController {
  constructor(private readonly uploads: UploadService) {}

  @Post('images')
  @ApiOperation({
    summary: 'Upload an image',
    description:
      'Requires the admin role and one of events:write, announcements:write, homepage:manage, groups:write, departments:create or departments:edit. Accepts one JPEG, PNG, or WebP image up to 5 MiB, stored under images/<folder>/.',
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
  @AdminScopes(
    'events:write',
    'announcements:write',
    'homepage:manage',
    'groups:write',
    'departments:create',
    'departments:edit',
  )
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  )
  image(
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Query() query: ImageUploadQueryDto,
  ) {
    return this.uploads.image(
      file,
      `${STORAGE_FOLDERS.images}/${query.folder ?? 'general'}`,
    );
  }
}
