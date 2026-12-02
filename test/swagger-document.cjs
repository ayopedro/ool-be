require('reflect-metadata');
const assert = require('node:assert/strict');
const { Test } = require('@nestjs/testing');
const { RequestMethod } = require('@nestjs/common');
const {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
} = require('@nestjs/common/constants');
const { MetadataScanner } = require('@nestjs/core');
const { ThrottlerGuard } = require('@nestjs/throttler');
const { createSwaggerDocument } = require('../dist/swagger');

function assertMatchesSchema(schema, value, path = 'response') {
  if (value === null && schema.nullable) return;
  if (schema.enum)
    assert.ok(schema.enum.includes(value), `${path}: unexpected enum value`);
  if (schema.type === 'object') {
    assert.ok(
      value && typeof value === 'object' && !Array.isArray(value),
      `${path}: expected object`,
    );
    for (const key of schema.required || [])
      assert.ok(Object.hasOwn(value, key), `${path}: missing ${key}`);
    for (const [key, item] of Object.entries(value)) {
      assert.ok(schema.properties?.[key], `${path}: undocumented ${key}`);
      assertMatchesSchema(schema.properties[key], item, `${path}.${key}`);
    }
  } else if (schema.type === 'array') {
    assert.ok(Array.isArray(value), `${path}: expected array`);
    value.forEach((item, index) =>
      assertMatchesSchema(schema.items, item, `${path}[${index}]`),
    );
  } else if (schema.type === 'integer') {
    assert.ok(Number.isInteger(value), `${path}: expected integer`);
  } else if (schema.type) {
    assert.equal(typeof value, schema.type, `${path}: wrong type`);
  }
}

async function checkServiceResponses(paths) {
  const { GroupsService } = require('../dist/groups/groups.service');
  const { MemberService } = require('../dist/members/member.service');
  const {
    DepartmentsService,
  } = require('../dist/departments/departments.service');
  const {
    FellowshipsService,
  } = require('../dist/fellowships/fellowships.service');
  const {
    NotificationsService,
  } = require('../dist/notifications/notifications.service');
  const { ContentService } = require('../dist/content/content.service');
  const {
    NewsletterCampaignService,
  } = require('../dist/newsletter/newsletter-campaign.service');
  const id = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
  const date = new Date('2026-01-01T00:00:00.000Z');
  const group = {
    id,
    slug: null,
    name: 'Group',
    tagline: 'Tagline',
    description: 'Description',
    leader: 'Leader',
    activities: 'Activities',
    image: null,
    audience: null,
    hue: null,
    access: 'open',
    archivedAt: null,
  };
  const groupService = new GroupsService({
    group: { findMany: async () => [group] },
  });
  const memberService = new MemberService({
    member: {
      findUnique: async () => ({
        id,
        firstName: 'A',
        lastName: 'B',
        phone: null,
        gender: 'UNSPECIFIED',
        dateOfBirth: null,
        ageVisible: false,
        weddingDate: null,
        celebrationsVisible: false,
        user: {
          email: 'a@example.test',
          isActive: true,
          emailVerified: true,
          isSuspended: false,
          lastLogin: null,
        },
      }),
    },
  });
  const departmentService = new DepartmentsService({
    department: {
      findFirst: async () => ({
        id,
        slug: 'test',
        name: 'Test',
        tagline: 'Tag',
        description: 'Description',
        leaderName: 'Leader',
        leaderMemberId: null,
        leaderUserId: null,
        activities: [],
        image: null,
        hue: null,
        isPublic: false,
        archived: false,
        leader: null,
        memberships: [{ member: { id, firstName: 'A', lastName: 'B' } }],
      }),
    },
  });
  const fellowshipService = new FellowshipsService(
    {
      fellowship: {
        findMany: async () => [
          {
            id,
            slug: 'fellowship',
            name: 'Name',
            description: 'Description',
            area: 'Area',
            meetingDayOfWeek: 1,
            meetingStartTime: '10:00',
            timezone: 'UTC',
            meetingMode: 'IN_PERSON',
            onlineMeetingUrl: null,
            venueName: null,
            leader: { id, userId: id, firstName: 'A', lastName: 'B' },
            _count: { memberships: 1 },
          },
        ],
      },
    },
    {},
  );
  const notificationService = new NotificationsService({
    notification: {
      findMany: async () => [
        {
          id,
          type: 'ANNOUNCEMENT',
          title: 'Title',
          body: 'Body',
          createdAt: date,
          readAt: null,
          targetKind: 'ANNOUNCEMENT',
          targetId: id,
          fellowshipId: null,
        },
      ],
    },
  });
  const event = {
    id,
    title: 'Event',
    description: null,
    date: '2026-01-01',
    times: '10:00',
    startsAt: null,
    startTimezone: null,
    location: null,
    imageUrl: null,
    imageAlt: null,
    calendarUrl: null,
    registrationUrl: null,
    createdAt: date,
  };
  const contentService = new ContentService(
    {
      $transaction: async (run) =>
        run({
          event: { create: async () => event },
        }),
    },
    {},
  );
  const campaignService = new NewsletterCampaignService(
    {
      newsletterCampaign: {
        findUnique: async () => ({
          id,
          documentId: 'newsletter',
          revision: 'rev',
        }),
      },
      newsletterDelivery: {
        groupBy: async () => [{ status: 'UNKNOWN', _count: { _all: 2 } }],
      },
    },
    {},
    {},
    {},
  );
  const user = {
    id,
    role: { name: 'admin', scopes: [{ name: 'departments:view' }] },
    permissionProfile: null,
  };
  const cases = [
    ['/groups', 'get', 200, await groupService.list()],
    ['/members/me', 'get', 200, await memberService.own(id)],
    [
      '/departments/{id}',
      'get',
      200,
      await departmentService.get(user, { id }),
    ],
    ['/fellowships', 'get', 200, await fellowshipService.list({})],
    ['/notifications', 'get', 200, await notificationService.list(id, {})],
    [
      '/events',
      'post',
      201,
      await contentService.createEvent({
        title: 'Event',
        date: '2026-01-01',
        times: '10:00',
      }),
    ],
    [
      '/newsletter/campaigns/{id}',
      'get',
      200,
      await campaignService.status(id),
    ],
  ];
  for (const [path, method, status, data] of cases) {
    const schema =
      paths[path][method].responses[status].content['application/json'].schema;
    assertMatchesSchema(
      schema,
      JSON.parse(JSON.stringify({ message: 'Success', data })),
      `${method} ${path}`,
    );
  }
}

async function applicationControllers() {
  const result = new Set();
  const visited = new Set();
  async function visit(input) {
    const resolved = await input;
    const module = typeof resolved === 'function' ? resolved : resolved?.module;
    if (!module || visited.has(module)) return;
    visited.add(module);
    for (const controller of Reflect.getMetadata('controllers', module) || []) {
      result.add(controller);
    }
    for (const child of [
      ...(Reflect.getMetadata('imports', module) || []),
      ...(resolved?.imports || []),
    ]) {
      await visit(child);
    }
  }
  await visit(require('../dist/app.module').AppModule);
  return [...result];
}

async function main() {
  const controllers = await applicationControllers();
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
  assert.deepEqual(paths['/groups'].get.security, [{ 'access-token': [] }, {}]);
  assert.deepEqual(paths['/groups'].post.security, [{ 'access-token': [] }]);
  assert.deepEqual(paths['/testimonies'].get.security, []);
  assert.deepEqual(paths['/testimonies'].post.security, [
    { 'access-token': [] },
  ]);
  assert.match(
    paths['/testimonies/pending'].get.description,
    /testimonies:moderate/,
  );
  const publicTestimony =
    paths['/testimonies'].get.responses['200'].content['application/json']
      .schema.properties.data.items;
  assert.deepEqual(Object.keys(publicTestimony.properties).sort(), [
    'authorName',
    'content',
    'createdAt',
    'id',
  ]);
  assert.equal(publicTestimony.properties.authorName.nullable, true);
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
  assert.equal(
    paths['/auth/email-verification/confirm'].post.responses['200'].content[
      'application/json'
    ].schema.properties.data.nullable,
    true,
  );
  assert.notEqual(
    paths['/auth/password/verify'].post.responses['200'].content[
      'application/json'
    ].schema.properties.data.nullable,
    true,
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
  assert.equal(schemas.SubmitTestimonyDto.properties.content.maxLength, 5000);
  assert.deepEqual(schemas.SubmitTestimonyDto.required.sort(), [
    'anonymous',
    'content',
  ]);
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
  assert.equal(schemas.CompletePasswordDto.properties.password.minLength, 8);
  assert.match(
    schemas.CompletePasswordDto.properties.password.description,
    /at least 8 characters/,
  );
  assert.match(
    paths['/access/scopes'].get.description,
    /Requires the admin role and at least one scope: access:read/,
  );
  assert.ok(paths['/fellowships/{id}/posts/{postId}'].delete);
  assert.match(
    schemas.CreateFellowshipDto.properties.onlineMeetingUrl.description,
    /ONLINE and HYBRID/,
  );
  assert.equal(schemas.CreateGroupDto.properties.image.nullable, true);
  assert.equal(
    schemas.PermissionProfileDto.properties.description.nullable,
    true,
  );
  assert.equal(schemas.CreateDepartmentDto.properties.name.minLength, 1);
  assert.equal(
    schemas.CreateFellowshipDto.properties.meetingDayOfWeek.type,
    'integer',
  );
  assert.equal(
    schemas.CreateManualLessonDto.properties.position.type,
    'integer',
  );
  assert.equal(
    paths['/departments/{id}/members/{memberId}'].delete.parameters.find(
      (p) => p.name === 'memberId',
    ).schema.format,
    'uuid',
  );
  assert.notEqual(
    paths['/groups/{id}'].get.parameters.find((p) => p.name === 'id').schema
      .format,
    'uuid',
  );
  assert.deepEqual(
    paths['/departments'].get.parameters.find((p) => p.name === 'archived')
      .schema.enum,
    ['true', 'false', '1', '0'],
  );
  assert.equal(
    paths['/members'].get.parameters.find((p) => p.name === 'page').required,
    false,
  );
  assert.equal(
    paths['/members'].get.parameters.find((p) => p.name === 'page').schema.type,
    'integer',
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
  assert.equal(
    incompletePayloads,
    0,
    'Every operation must have a detailed success payload',
  );
  const handlers = new Map();
  const scanner = new MetadataScanner();
  for (const controller of controllers) {
    for (const method of scanner.getAllMethodNames(controller.prototype)) {
      handlers.set(`${controller.name}_${method}`, {
        controller,
        handler: controller.prototype[method],
      });
    }
  }
  assert.ok(operations.every((operation) => Array.isArray(operation.security)));
  assert.ok(
    operations.every(
      (operation) => operation.summary && operation.tags?.length,
    ),
  );
  for (const operation of operations) {
    const target = handlers.get(operation.operationId);
    assert.ok(target, `Missing handler for ${operation.operationId}`);
    const { handler, controller } = target;
    const status =
      Reflect.getMetadata(HTTP_CODE_METADATA, handler) ??
      (Reflect.getMetadata(METHOD_METADATA, handler) === RequestMethod.POST
        ? 201
        : 200);
    assert.ok(
      operation.responses[status],
      `Incorrect success status for ${operation.operationId}`,
    );
    const metadata = (key) =>
      Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, controller);
    const scheme =
      metadata('authStrategy') === 'refresh' ? 'refresh-token' : 'access-token';
    const expectedSecurity = metadata('optionalAuth')
      ? [{ [scheme]: [] }, {}]
      : metadata('isPublic')
        ? []
        : [{ [scheme]: [] }];
    assert.deepEqual(
      operation.security,
      expectedSecurity,
      `Incorrect security for ${operation.operationId}`,
    );
    assert.ok(
      Object.entries(operation.responses).some(
        ([status, response]) =>
          status === '204'
            ? !response.content
            : status.startsWith('2') &&
              (response.content?.['application/json']?.schema?.properties?.data ||
                response.content?.['application/pdf']?.schema?.format === 'binary'),
      ),
      `Missing success envelope for ${operation.operationId}: ${JSON.stringify(operation.responses)}`,
    );
    if (operation.requestBody) {
      assert.ok(
        operation.responses['400'],
        `Missing validation error for ${operation.operationId}`,
      );
    }
    if (operation.security.length) {
      assert.ok(
        operation.responses['401'],
        `Missing authentication error for ${operation.operationId}`,
      );
    }
    if (
      operation.parameters?.some(
        (parameter) =>
          parameter.in === 'path' && parameter.schema?.format === 'uuid',
      )
    ) {
      assert.ok(
        operation.responses['400'],
        `Missing UUID validation error for ${operation.operationId}`,
      );
    }
    for (const [status, response] of Object.entries(operation.responses)) {
      if (Number(status) < 400) continue;
      const error =
        response.content?.['application/json']?.schema?.properties?.error;
      assert.ok(
        error?.properties?.statusCode && error?.properties?.message,
        `Missing error envelope for ${operation.operationId} ${status}`,
      );
    }
  }
  await checkServiceResponses(paths);
  console.log(
    `Swagger operations with explicit summaries: ${documented}/${operations.length}`,
  );
  console.log(
    `Operations without a detailed success payload: ${incompletePayloads}`,
  );
  await app.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
