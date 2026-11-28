require('reflect-metadata');
const assert = require('node:assert/strict');
const { Test } = require('@nestjs/testing');
const { ThrottlerGuard } = require('@nestjs/throttler');
const { AdminGuard } = require('../dist/auth/admin.guard');
const { createSwaggerDocument } = require('../dist/swagger');

const controllers = [
  require('../dist/app.controller').AppController,
  require('../dist/access/access.controller').AccessController,
  require('../dist/audit/audit.controller').AuditController,
  require('../dist/auth/auth.controller').AuthController,
  require('../dist/content/content.controller').ContentController,
  require('../dist/departments/departments.controller').DepartmentsController,
  require('../dist/fellowships/fellowships.controller').FellowshipsController,
  require('../dist/fellowships/manual.controller').FellowshipManualController,
  require('../dist/fellowships/manual.controller').SundaySchoolManualController,
  require('../dist/groups/groups.controller').GroupsController,
  require('../dist/health/health.controller').HealthController,
  require('../dist/members/member.controller').MemberController,
  require('../dist/newsletter/newsletter.controller').NewsletterController,
  require('../dist/notifications/notifications.controller')
    .NotificationsController,
  require('../dist/uploads/upload.controller').UploadController,
];

async function main() {
  const dependencies = new Set();
  for (const controller of controllers) {
    const types = [
      ...(Reflect.getMetadata('design:paramtypes', controller) || []),
    ];
    for (const { index, param } of Reflect.getMetadata(
      'self:paramtypes',
      controller,
    ) || []) {
      types[index] = param;
    }
    for (const type of types) if (type) dependencies.add(type);
  }
  const module = await Test.createTestingModule({
    controllers,
    providers: [...dependencies].map((provide) => ({ provide, useValue: {} })),
  })
    .overrideGuard(ThrottlerGuard)
    .useValue({ canActivate: () => true })
    .overrideGuard(AdminGuard)
    .useValue({ canActivate: () => true })
    .compile();
  const app = module.createNestApplication();
  const document = createSwaggerDocument(app);
  const paths = document.paths;
  assert.equal(
    document.components.securitySchemes['access-token'].scheme,
    'bearer',
  );
  assert.equal(
    document.components.securitySchemes['refresh-token'].scheme,
    'bearer',
  );

  const login = paths['/auth/login'].post;
  assert.equal(login.summary, 'Sign in with email and password');
  assert.deepEqual(login.security, []);
  assert.equal(
    login.responses['200'].content['application/json'].schema.properties.data
      .properties.user.properties.profile.nullable,
    true,
  );
  assert.equal(
    login.responses['429'].content['application/json'].schema.properties.error
      .properties.statusCode.example,
    429,
  );
  assert.deepEqual(paths['/auth/refresh'].post.security, [
    { 'refresh-token': [] },
  ]);
  assert.deepEqual(paths['/auth/me'].get.security, [{ 'access-token': [] }]);
  assert.deepEqual(paths['/groups'].get.security, []);
  assert.deepEqual(paths['/groups'].post.security, [{ 'access-token': [] }]);
  assert.match(paths['/groups'].post.description, /groups:write/);
  assert.deepEqual(paths['/fellowship-manual/lessons'].get.security, []);
  assert.deepEqual(paths['/fellowship-manual/lessons'].post.security, [
    { 'access-token': [] },
  ]);
  assert.match(
    paths['/sunday-school-manual/lessons'].post.description,
    /manuals:manage/,
  );
  assert.equal(
    paths['/auth/logout'].post.responses['200'].content['application/json']
      .schema.properties.data.example,
    null,
  );
  const upload = paths['/uploads/images'].post;
  assert.equal(
    upload.requestBody.content['multipart/form-data'].schema.properties.file
      .format,
    'binary',
  );
  assert.equal(
    upload.responses['201'].content['application/json'].schema.properties.data
      .properties.url.type,
    'string',
  );
  assert.equal(
    paths['/health/ready'].get.responses['503'].content['application/json']
      .schema.properties.error.properties.errors.type,
    'object',
  );
  assert.deepEqual(paths['/fellowships'].get.security, [
    { 'access-token': [] },
    {},
  ]);
  assert.equal(
    paths['/fellowships'].get.responses['200'].content['application/json']
      .schema.properties.data.properties.nextCursor.nullable,
    true,
  );
  assert.equal(
    paths['/groups/{id}/join'].post.responses['201'].content['application/json']
      .schema.properties.data.properties.status.enum[1],
    'pending',
  );
  assert.equal(
    paths['/fellowship-manual/lessons/{id}'].delete.responses['200'].content[
      'application/json'
    ].schema.properties.data.example,
    null,
  );
  assert.equal(
    paths['/newsletter/campaigns/{id}/retry'].post.responses['202'].content[
      'application/json'
    ].schema.properties.data.properties.retried.type,
    'integer',
  );
  const schemas = document.components.schemas;
  assert.equal(schemas.LoginDto.properties.email.maxLength, 320);
  assert.equal(
    schemas.PermissionProfileDto.properties.scopeIds.items.format,
    'uuid',
  );
  assert.equal(
    schemas.CreateDepartmentDto.properties.activities.items.maxLength,
    500,
  );
  assert.deepEqual(
    schemas.RetryNewsletterDto.properties.acknowledgePossibleDuplicates.enum,
    [true],
  );
  assert.equal(schemas.CompletePasswordDto.properties.password.minLength, 12);
  assert.match(
    schemas.CompletePasswordDto.properties.password.description,
    /uppercase/,
  );
  assert.match(
    schemas.CreateFellowshipDto.properties.onlineMeetingUrl.description,
    /ONLINE and HYBRID/,
  );
  const operations = Object.values(paths).flatMap((path) =>
    ['get', 'post', 'put', 'patch', 'delete'].flatMap((method) =>
      path[method] ? [path[method]] : [],
    ),
  );
  const documented = operations.filter((operation) => operation.summary).length;
  const incompletePayloads = operations.filter((operation) =>
    Object.values(operation.responses).some((response) =>
      response.description?.includes('data shape is not yet documented'),
    ),
  ).length;
  assert.ok(operations.every((operation) => Array.isArray(operation.security)));
  assert.ok(
    operations.every(
      (operation) => operation.summary && operation.tags?.length,
    ),
  );
  for (const operation of operations) {
    assert.ok(
      Object.entries(operation.responses).some(
        ([status, response]) =>
          status.startsWith('2') &&
          response.content?.['application/json']?.schema?.properties?.data,
      ),
      `Missing success envelope for ${operation.operationId}: ${JSON.stringify(operation.responses)}`,
    );
  }
  console.log(
    `Swagger operations with explicit summaries: ${documented}/${operations.length}`,
  );
  console.log(`Operations without a detailed success payload: ${incompletePayloads}`);
  await app.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
