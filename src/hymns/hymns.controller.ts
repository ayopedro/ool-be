import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { HymnQueryDto } from './hymns.dto';
import { HymnsService } from './hymns.service';

const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const nullableInteger = { type: 'integer', nullable: true } as const;
const summary = { number: integer, title: text, section: text };

@ApiTags('Hymns')
@Controller('hymns')
@IsPublic()
export class HymnsController {
  constructor(private readonly hymns: HymnsService) {}

  @Get()
  @ApiOperation({
    summary: 'The hymns, or those matching a search',
    description:
      'In book order. A search looks at numbers, titles and verses, and puts title matches first.',
  })
  @ApiEnvelope(200, array(object(summary)))
  @ApiErrors(400)
  list(@Query() query: HymnQueryDto) {
    return this.hymns.list(query.q);
  }

  @Get(':number')
  @ApiOperation({ summary: 'One hymn, with its verses' })
  @ApiParam({ name: 'number', type: 'integer', example: 1 })
  @ApiEnvelope(
    200,
    object({
      ...summary,
      writers: array(
        object({
          name: text,
          role: { type: 'string', enum: ['author', 'translator'] },
          died: {
            ...nullableInteger,
            description: 'Null when the words are old and anonymous.',
          },
        }),
      ),
      verses: array(
        object({ refrain: { type: 'boolean' }, lines: array(text) }),
      ),
      previousNumber: nullableInteger,
      nextNumber: nullableInteger,
    }),
  )
  @ApiErrors(400, 404)
  byNumber(@Param('number', ParseIntPipe) number: number) {
    return this.hymns.byNumber(number);
  }
}
