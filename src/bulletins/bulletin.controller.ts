import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { IsString, ValidateIf } from 'class-validator';
import { Audit } from '../audit/audit-action.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import {
  bulletinFileName,
  BulletinService,
  MAX_BULLETIN_BYTES,
} from './bulletin.service';

class CreateBulletinDto {
  @IsString()
  sundayDate!: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  title?: string;
}

const bulletinSchema = {
  type: 'object' as const,
  required: ['id', 'sundayDate', 'title', 'createdAt'],
  properties: {
    id: { type: 'string' as const, format: 'uuid' },
    sundayDate: { type: 'string' as const, format: 'date' },
    title: { type: 'string' as const, nullable: true },
    createdAt: { type: 'string' as const, format: 'date-time' },
  },
};

const fileUpload = FileInterceptor('file', {
  limits: { fileSize: MAX_BULLETIN_BYTES + 1, files: 1 },
});

@ApiTags('Bulletins')
@Controller('bulletins')
export class BulletinController {
  constructor(private readonly bulletins: BulletinService) {}

  @Get()
  @IsPublic()
  @ApiOperation({ summary: 'List public bulletins, newest Sunday first' })
  @ApiEnvelope(200, { type: 'array', items: bulletinSchema })
  list() {
    return this.bulletins.list();
  }

  @Get(':id/pdf')
  @IsPublic()
  @ApiOperation({ summary: 'View a bulletin PDF; use download=1 to download' })
  @ApiQuery({ name: 'download', required: false, enum: ['1'] })
  @ApiResponse({
    status: 200,
    description: 'PDF',
    content: {
      'application/pdf': { schema: { type: 'string', format: 'binary' } },
    },
  })
  @ApiErrors(400, 404)
  async pdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('download') download: string | undefined,
    @Res() response: Response,
  ) {
    const bulletin = await this.bulletins.pdf(id);
    const name = bulletinFileName(bulletin.sundayDate, bulletin.title);
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download === '1' ? 'attachment' : 'inline'}; filename="${name}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cache-Control': 'no-store',
    });
    response.send(Buffer.from(bulletin.pdf));
  }

  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Upload a Sunday bulletin' })
  @Audit('bulletin_create')
  @AdminScopes('bulletins:write')
  @UseInterceptors(fileUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['sundayDate', 'file'],
      properties: {
        sundayDate: { type: 'string', format: 'date' },
        title: {
          type: 'string',
          description: 'Optional; trimmed, nonblank, at most 200 characters',
        },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiEnvelope(201, bulletinSchema)
  @ApiErrors(400, 401, 403, 413)
  create(
    @Body() body: CreateBulletinDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.bulletins.create(body.sundayDate, file, body.title);
  }

  @Put(':id/pdf')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Replace a Sunday bulletin PDF' })
  @Audit('bulletin_replace')
  @AdminScopes('bulletins:write')
  @UseInterceptors(fileUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiEnvelope(200, bulletinSchema)
  @ApiErrors(400, 401, 403, 404, 413)
  replace(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.bulletins.replace(id, file);
  }

  @Delete(':id')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete a bulletin and its PDF' })
  @Audit('bulletin_delete')
  @AdminScopes('bulletins:write')
  @ApiEnvelope(200, bulletinSchema)
  @ApiErrors(400, 401, 403, 404)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const removed = await this.bulletins.remove(id);
    request.auditTarget = removed.title
      ? `${removed.title}, ${removed.sundayDate}`
      : removed.sundayDate;
    return removed;
  }
}
