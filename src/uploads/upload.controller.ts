import {
  Controller,
  Inject,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AdminGuard } from '../auth/admin.guard';
import { Scopes } from '../common/decorators/scopes.decorator';
import { MAX_IMAGE_BYTES, UploadService } from './upload.service';

@Controller('uploads')
export class UploadController {
  constructor(@Inject(UploadService) private readonly uploads: UploadService) {}

  @Post('images')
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
