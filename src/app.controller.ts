import { Controller, Get } from '@nestjs/common';
import { ApiInternalServerErrorResponse, ApiOkResponse } from '@nestjs/swagger';
import { AppService } from './app.service';
import { IsPublic } from './common/decorators/is-public.decorator';

@IsPublic()
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['message', 'data'],
      properties: {
        message: { type: 'string', example: 'Success' },
        data: { type: 'string', example: 'Hello World!' },
      },
    },
  })
  @ApiInternalServerErrorResponse({
    schema: {
      type: 'object',
      required: ['error'],
      properties: {
        error: {
          type: 'object',
          required: ['statusCode', 'message'],
          properties: {
            statusCode: { type: 'integer', example: 500 },
            message: { type: 'string', example: 'Internal server error' },
          },
        },
      },
    },
  })
  getHello(): string {
    return this.appService.getHello();
  }
}
