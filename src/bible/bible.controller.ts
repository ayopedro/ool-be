import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiParam,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { BibleService } from './bible.service';

const text = { type: 'string' } as const;
const version = object({
  id: { type: 'integer' },
  abbreviation: text,
  title: text,
  copyright: {
    type: 'string',
    description:
      'Must be shown as plain text next to any Bible text, as the licence requires.',
  },
});
const passage = object({
  passageId: { ...text, example: 'JHN.3.16' },
  reference: { ...text, example: 'John 3:16' },
  text: {
    ...text,
    description: 'Plain text without verse numbers, one paragraph per line.',
  },
  blocks: {
    type: 'array',
    description:
      'Paragraphs and headings. Paragraph segments carry `verse` where a verse starts, `wj` for words of Jesus and `em` for italics.',
    items: { type: 'object' },
  },
  version,
});

export class BibleVersionQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    description:
      'A version id from /bible/versions. Defaults to the church’s version.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}

@ApiTags('Bible')
@Controller('bible')
export class BibleController {
  constructor(@Inject(BibleService) private readonly bible: BibleService) {}

  @Get('verse-of-the-day')
  @IsPublic()
  @ApiOperation({
    summary: "Today's verse of the day, from YouVersion",
    description: 'Changes at midnight in BIBLE_TIMEZONE.',
  })
  @ApiEnvelope(
    200,
    object({ date: { type: 'string', format: 'date' }, ...passage.properties }),
  )
  @ApiErrors(502, 503)
  verseOfTheDay() {
    return this.bible.verseOfTheDay();
  }

  @Get('books')
  @ApiOperation({ summary: 'Books and chapters, for choosing a passage' })
  @ApiEnvelope(
    200,
    array(
      object({
        id: { ...text, description: 'USFM book code, such as JHN.' },
        title: text,
        canon: {
          type: 'string',
          enum: ['old_testament', 'new_testament', 'deuterocanon'],
        },
        chapters: array(
          object({
            number: text,
            passageId: { ...text, example: 'JHN.3' },
            verseCount: { type: 'integer' },
          }),
        ),
      }),
    ),
  )
  @ApiErrors(401, 502, 503)
  books(@Query() query: BibleVersionQueryDto) {
    return this.bible.books(query.version);
  }

  @Get('versions')
  @ApiOperation({
    summary: 'Bible versions available to read',
    description:
      'English versions the app is licensed for, and which one is the default.',
  })
  @ApiErrors(401, 502, 503)
  async versions() {
    const [versions, defaultId] = await Promise.all([
      this.bible.versions(),
      this.bible.defaultVersionId(),
    ]);
    return { defaultId, versions };
  }

  @Get('passages/:passageId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Read a verse, verse range or chapter',
    description:
      'Passages use USFM ids: JHN.3.16, JHN.3.16-18 (same chapter) or JHN.3 (whole chapter).',
  })
  @ApiParam({ name: 'passageId', example: 'JHN.3.16' })
  @ApiEnvelope(200, passage)
  @ApiErrors(400, 401, 404, 429, 502, 503)
  passage(
    @Param('passageId') passageId: string,
    @Query() query: BibleVersionQueryDto,
  ) {
    return this.bible.passage(passageId, query.version);
  }
}
