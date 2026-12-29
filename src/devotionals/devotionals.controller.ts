import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { DevotionalAudience } from '../generated/prisma/enums';
import { MAX_DEVOTIONAL_FILE_BYTES } from './devotional-csv';
import { DevotionalAudienceDto, DevotionalQueryDto } from './devotionals.dto';
import { DevotionalsService } from './devotionals.service';

const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const day = { type: 'string', format: 'date' } as const;
const nullableDay = { ...day, nullable: true } as const;
const audience = {
  type: 'string' as const,
  enum: Object.values(DevotionalAudience),
};
const linkedText = {
  ...array(
    object(
      {
        text,
        passageId: {
          ...text,
          example: 'JHN.3.16',
          description: 'For GET /bible/passages/:passageId.',
        },
      },
      ['passageId'],
    ),
  ),
  description:
    'The text in pieces, to show one after another; Bible references carry a `passageId`.',
};
const devotional = object({
  date: day,
  audience,
  title: text,
  memoryVerse: object({ reference: linkedText, text }),
  bibleReading: linkedText,
  message: { ...array(linkedText), description: 'One item per paragraph.' },
  point: { ...object({ heading: text, text: linkedText }), nullable: true },
  bibleInOneYear: { ...linkedText, nullable: true },
  hymn: { ...text, nullable: true },
  previousDate: nullableDay,
  nextDate: nullableDay,
  audiences: {
    ...array(audience),
    description: 'Who there is a devotional for on this day.',
  },
});

@ApiTags('Devotionals')
@Controller('devotionals')
export class DevotionalsController {
  constructor(private readonly devotionals: DevotionalsService) {}

  @Get('today')
  @IsPublic()
  @ApiOperation({
    summary: "Today's Open Heavens devotional",
    description:
      'Changes at midnight UK time. `devotional` is null when there is none for today.',
  })
  @ApiEnvelope(
    200,
    object({ date: day, devotional: { ...devotional, nullable: true } }),
  )
  @ApiErrors(400)
  today(@Query() query: DevotionalQueryDto) {
    return this.devotionals.today(query.audience);
  }

  @Get('summary')
  @AdminScopes('devotionals:manage')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Which devotionals are stored, by year' })
  @ApiEnvelope(
    200,
    array(
      object({
        year: integer,
        audience,
        count: integer,
        firstDate: day,
        lastDate: day,
      }),
    ),
  )
  @ApiErrors(401, 403)
  summary() {
    return this.devotionals.summary();
  }

  @Get(':date')
  @IsPublic()
  @ApiOperation({
    summary: "An earlier day's devotional",
    description: 'Days after today return 404 until they come.',
  })
  @ApiParam({ name: 'date', example: '2027-01-01' })
  @ApiEnvelope(
    200,
    object({ date: { ...day, description: 'Today.' }, devotional }),
  )
  @ApiErrors(400, 404)
  byDate(@Param('date') date: string, @Query() query: DevotionalQueryDto) {
    return this.devotionals.byDate(date, query.audience);
  }

  @Post('import')
  @HttpCode(200)
  @Audit('devotionals_import')
  @AdminScopes('devotionals:manage')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_DEVOTIONAL_FILE_BYTES, files: 1 },
    }),
  )
  @ApiBearerAuth('access-token')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Import devotionals from a CSV file',
    description:
      'Columns: date, title, memory_verse, memory_verse_text, bible_reading and message, and optionally point_heading, point, bible_in_one_year and hymn. Replaces the days in the file; if any row is wrong, nothing is saved.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['audience', 'file'],
      properties: { audience, file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiEnvelope(
    200,
    object({
      audience,
      imported: integer,
      replaced: integer,
      firstDate: day,
      lastDate: day,
      missingCount: {
        ...integer,
        description: 'Days between the first and last that the file skips.',
      },
      missingDates: { ...array(day), description: 'The first ten of them.' },
    }),
  )
  @ApiErrors(400, 401, 403, 413)
  async import(
    @Body() body: DevotionalAudienceDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!file) throw new BadRequestException('Choose a CSV file');
    const result = await this.devotionals.import(file.buffer, body.audience);
    request.auditTarget = `${result.imported} ${result.audience.toLowerCase()} devotionals, ${result.firstDate} to ${result.lastDate}`;
    return result;
  }

  @Delete('years/:year')
  @Audit('devotionals_delete')
  @AdminScopes('devotionals:manage')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Remove a year of devotionals for one audience' })
  @ApiEnvelope(200, object({ year: integer, audience, removed: integer }))
  @ApiErrors(400, 401, 403, 404)
  async removeYear(
    @Param('year', ParseIntPipe) year: number,
    @Query() query: DevotionalAudienceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const result = await this.devotionals.removeYear(year, query.audience);
    request.auditTarget = `${result.year} ${result.audience.toLowerCase()} devotionals`;
    return result;
  }
}
