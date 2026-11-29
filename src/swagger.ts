import { INestApplication, ParseUUIDPipe } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AUTH_STRATEGY_KEY } from './common/decorators/auth-strategy.decorator';
import { IS_PUBLIC_KEY } from './common/decorators/is-public.decorator';
import { OPTIONAL_AUTH_KEY } from './common/decorators/optional-auth.decorator';
import { SCOPES_KEY } from './common/decorators/scopes.decorator';
import { ADMIN_ONLY_KEY } from './common/decorators/admin-scopes.decorator';
import { AUTH_TOKEN_TYPE } from './auth/auth.constants';
import { envelopeSchema, errorSchema } from './common/swagger-responses';

export function createSwaggerDocument(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('OOL API')
    .setDescription(
      'JSON responses use a message and data envelope. Errors use an error object with statusCode and message; validation messages may be an array.',
    )
    .setVersion('0.0.1')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Access token',
      },
      'access-token',
    )
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Refresh token',
      },
      'refresh-token',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const reflector = app.get(Reflector);
  const scanner = new MetadataScanner();
  const policies = new Map<
    string,
    {
      security: Record<string, string[]>[];
      scopes?: string[];
      adminOnly: boolean;
      uuidParams: string[];
    }
  >();

  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype;
      if (!controller) continue;
      for (const method of scanner.getAllMethodNames(controller.prototype)) {
        const handler = controller.prototype[method] as Function;
        const targets = [handler, controller];
        const optional = reflector.getAllAndOverride<boolean>(
          OPTIONAL_AUTH_KEY,
          targets,
        );
        const isPublic = reflector.getAllAndOverride<boolean>(
          IS_PUBLIC_KEY,
          targets,
        );
        const strategy = reflector.getAllAndOverride<string>(
          AUTH_STRATEGY_KEY,
          targets,
        );
        const scheme =
          strategy === AUTH_TOKEN_TYPE.REFRESH
            ? 'refresh-token'
            : 'access-token';
        const args: Record<string, { data?: unknown; pipes?: unknown[] }> =
          Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, method) ?? {};
        const uuidParams = Object.values(args)
          .filter((arg) =>
            arg.pipes?.some(
              (pipe) => pipe === ParseUUIDPipe || pipe instanceof ParseUUIDPipe,
            ),
          )
          .map((arg) => arg.data)
          .filter((name): name is string => typeof name === 'string');
        policies.set(`${controller.name}_${method}`, {
          security: optional
            ? [{ [scheme]: [] }, {}]
            : isPublic
              ? []
              : [{ [scheme]: [] }],
          scopes: reflector.getAllAndOverride<string[]>(SCOPES_KEY, targets),
          adminOnly:
            reflector.getAllAndOverride<boolean>(ADMIN_ONLY_KEY, targets) ===
            true,
          uuidParams,
        });
      }
    }
  }

  for (const path of Object.values(document.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const operation = path[method];
      const policy = operation?.operationId
        ? policies.get(operation.operationId)
        : undefined;
      if (!operation || !policy) continue;
      operation.security = policy.security;
      for (const parameter of operation.parameters ?? []) {
        if (
          !('$ref' in parameter) &&
          parameter.in === 'path' &&
          policy.uuidParams.includes(parameter.name)
        ) {
          parameter.schema = { type: 'string', format: 'uuid' };
        }
      }
      if (policy.scopes?.length) {
        const scopeDescription = `Requires ${policy.adminOnly ? 'the admin role and ' : ''}at least one scope: ${policy.scopes.join(', ')}. Additional authorization rules may apply.`;
        operation.description = [operation.description, scopeDescription]
          .filter(Boolean)
          .join('\n\n');
      }
      for (const [status, response] of Object.entries(operation.responses)) {
        if (status.startsWith('2') && response && !('$ref' in response)) {
          if (status === '204') continue;
          const pdf = response.content?.['application/pdf']?.schema;
          if (pdf && !('$ref' in pdf) && pdf.format === 'binary') continue;
          const schema = response.content?.['application/json']?.schema;
          if (
            schema &&
            !('$ref' in schema) &&
            schema.properties?.message &&
            schema.properties.data
          )
            continue;
          response.description =
            'Success. The response data shape is not yet documented.';
          response.content = {
            'application/json': { schema: envelopeSchema({}) },
          };
        }
      }
      const errorStatuses = [
        500,
        ...(policy.security.length ? [401] : []),
        ...(policy.scopes?.length ? [403] : []),
      ];
      for (const status of errorStatuses) {
        operation.responses[status] ??= {
          description: `HTTP ${status} error`,
          content: {
            'application/json': { schema: errorSchema(status) },
          },
        };
      }
    }
  }
  return document;
}

export function setupSwagger(app: INestApplication): void {
  const document = createSwaggerDocument(app);
  SwaggerModule.setup('docs', app, document);
}
