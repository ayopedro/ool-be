import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { ApiErrors } from '../common/swagger-responses';
import {
  recordBrowserEvents,
  telemetryEnabled,
  type BrowserEvent,
} from './telemetry';

export function parseBrowserEvents(body: unknown): BrowserEvent[] {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !('events' in body) ||
    !Array.isArray(body.events) ||
    body.events.length < 1 ||
    body.events.length > 10
  ) {
    throw new BadRequestException('Invalid telemetry payload');
  }
  return body.events.map((event: unknown): BrowserEvent => {
    if (
      !event ||
      typeof event !== 'object' ||
      Array.isArray(event) ||
      !('type' in event)
    ) {
      throw new BadRequestException('Invalid telemetry payload');
    }
    if (
      event.type === 'page_load' &&
      Object.keys(event).length === 2 &&
      'durationMs' in event &&
      typeof event.durationMs === 'number' &&
      Number.isInteger(event.durationMs) &&
      event.durationMs >= 0 &&
      event.durationMs <= 60000
    ) {
      return { type: 'page_load', durationMs: event.durationMs };
    }
    if (
      (event.type === 'runtime_error' ||
        event.type === 'unhandled_rejection') &&
      Object.keys(event).length === 1
    ) {
      return { type: event.type };
    }
    throw new BadRequestException('Invalid telemetry payload');
  });
}

@ApiTags('Telemetry')
@Controller('telemetry')
export class TelemetryController {
  @Post('browser')
  @HttpCode(204)
  @IsPublic()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @ApiOperation({ summary: 'Submit anonymous browser telemetry' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['events'],
      additionalProperties: false,
      properties: {
        events: {
          type: 'array',
          minItems: 1,
          maxItems: 10,
          items: {
            oneOf: [
              {
                type: 'object',
                required: ['type', 'durationMs'],
                additionalProperties: false,
                properties: {
                  type: { type: 'string', enum: ['page_load'] },
                  durationMs: { type: 'integer', minimum: 0, maximum: 60000 },
                },
              },
              {
                type: 'object',
                required: ['type'],
                additionalProperties: false,
                properties: {
                  type: {
                    type: 'string',
                    enum: ['runtime_error', 'unhandled_rejection'],
                  },
                },
              },
            ],
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 204,
    description: 'Accepted without response content',
  })
  @ApiErrors(400, 413, 415, 429, 503)
  ingest(@Req() req: Request, @Body() body: unknown): void {
    if (!req.is('application/json')) throw new UnsupportedMediaTypeException();
    const events = parseBrowserEvents(body);
    if (!telemetryEnabled())
      throw new ServiceUnavailableException('Telemetry is not configured');
    recordBrowserEvents(events);
  }
}
