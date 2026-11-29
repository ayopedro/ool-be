import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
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
  text,
  version,
});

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
  books() {
    return this.bible.books();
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
  passage(@Param('passageId') passageId: string) {
    return this.bible.passage(passageId);
  }
}
