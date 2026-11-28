import { applyDecorators } from '@nestjs/common';
import { ApiResponse, type SchemaObject } from '@nestjs/swagger';

export const nullData: SchemaObject = {
  type: 'object',
  nullable: true,
  enum: [null],
  example: null,
};

export function envelopeSchema(data: SchemaObject): SchemaObject {
  return {
    type: 'object',
    required: ['message', 'data'],
    properties: {
      message: { type: 'string', example: 'Success' },
      data,
    },
  };
}

export function errorSchema(status: number): SchemaObject {
  return {
    type: 'object',
    required: ['error'],
    properties: {
      error: {
        type: 'object',
        required: ['statusCode', 'message'],
        properties: {
          statusCode: { type: 'integer', example: status },
          message: {
            oneOf: [
              { type: 'string' },
              { type: 'array', items: { type: 'string' } },
            ],
          },
          errors: {
            type: 'object',
            additionalProperties: {
              type: 'array',
              items: { type: 'string' },
            },
          },
        },
      },
    },
  };
}

export function ApiEnvelope(status: number, data: SchemaObject) {
  return ApiResponse({
    status,
    description: 'Success',
    schema: envelopeSchema(data),
  });
}

export function ApiErrors(...statuses: number[]) {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: `HTTP ${status} error`,
        schema: errorSchema(status),
      }),
    ),
  );
}
