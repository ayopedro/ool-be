import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { ApiEnvelope } from '../common/swagger-responses';
import { MAX_IMAGE_BYTES } from './upload.service';

/**
 * An endpoint that takes one image as the multipart field `file`, up to
 * MAX_IMAGE_BYTES, and answers with its address under `responseKey`.
 */
export function ImageUpload(responseKey = 'url') {
  return applyDecorators(
    ApiConsumes('multipart/form-data'),
    ApiBody({
      required: true,
      schema: {
        type: 'object',
        required: ['file'],
        properties: { file: { type: 'string', format: 'binary' } },
      },
    }),
    ApiEnvelope(201, {
      type: 'object',
      required: [responseKey],
      properties: { [responseKey]: { type: 'string' } },
    }),
    UseInterceptors(
      FileInterceptor('file', {
        limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
      }),
    ),
  );
}
