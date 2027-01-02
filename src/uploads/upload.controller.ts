import {
  Controller,
  ForbiddenException,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ImageUpload } from './image-upload.decorator';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithUser } from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiErrors } from '../common/swagger-responses';
import { STORAGE_FOLDERS } from '../storage/object-storage';
import { ImageUploadQueryDto } from './upload.dto';
import { UploadService } from './upload.service';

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
  @AdminScopes(
    'events:write',
    'announcements:write',
    'homepage:manage',
    'groups:write',
    'departments:create',
    'departments:edit',
  )
  @ImageUpload()
  image(
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Query() query: ImageUploadQueryDto,
  ) {
    return this.uploads.image(
      file,
      `${STORAGE_FOLDERS.images}/${query.folder ?? 'general'}`,
    );
  }

  @Post('post-images')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Upload a photo for a wall post',
    description:
      'For any member. Accepts one JPEG, PNG or WebP image up to 5 MiB, resized to at most 1600px and stored as WebP under images/posts/. Add the returned URL to a feed, group, department or fellowship post.',
  })
  @ImageUpload()
  postImage(
    @Req() request: RequestWithUser,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    if (!request.user.member)
      throw new ForbiddenException('Complete your profile to share photos');
    return this.uploads.postImage(file);
  }
}
